// Scheduled jobs: spike alerts (every 15 min), retention cleanup (daily), weekly email report (Mondays).
import { localDayStart, tzOffsetMinutes } from './lib.js';
import { getSites } from './sites.js';
import { breakdown, crawlers, eventsBreakdown, goals, overview } from './stats.js';

export const SETTING_DEFAULTS = {
  report_enabled: '0',
  report_email: '',
  alerts_enabled: '0',
  alert_email: '',
  alert_webhook: '',
  alert_multiplier: '3',
  alert_min_visitors: '20',
  retention_days: '395',
  email_from: '',
  base_url: '',
};

export async function getSettings(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
  const out = { ...SETTING_DEFAULTS };
  for (const r of results) out[r.key] = r.value;
  return out;
}

export async function putSettings(env, patch) {
  const stmts = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in SETTING_DEFAULTS)) continue;
    stmts.push(env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, String(v ?? '')));
  }
  if (stmts.length) await env.DB.batch(stmts);
}

// ---------------- delivery ----------------
export async function sendEmail(env, settings, { to, subject, html, text }) {
  if (!to) throw new Error('No recipient email set');
  const from = settings.email_from || env.EMAIL_FROM;
  if (env.RESEND_API_KEY) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: from || 'Footfall <onboarding@resend.dev>', to: [to], subject, html, text }),
    });
    if (!r.ok) throw new Error('Resend: ' + (await r.text()).slice(0, 200));
    return;
  }
  if (env.EMAIL && typeof env.EMAIL.send === 'function') {
    if (!from) throw new Error('Set a "from" address on a domain you have onboarded to Cloudflare Email');
    await env.EMAIL.send({ from, to, subject, html, text });
    return;
  }
  throw new Error('No email provider: add the EMAIL send_email binding or a RESEND_API_KEY secret');
}

export async function sendWebhook(url, text) {
  if (!url) return;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, content: text }) });
  if (!r.ok) throw new Error('Webhook returned ' + r.status);
}

// ---------------- spike alerts ----------------
export async function checkSpikes(env, { force = false } = {}) {
  const settings = await getSettings(env);
  if (settings.alerts_enabled !== '1' && !force) return [];
  const mult = Number(settings.alert_multiplier) || 3;
  const min = Number(settings.alert_min_visitors) || 20;
  const now = Date.now();
  const sent = [];
  for (const site of (await getSites(env, true)).values()) {
    const cur = await env.DB.prepare('SELECT COUNT(DISTINCT visitor) AS n FROM sessions WHERE site_id = ? AND start_ts >= ?').bind(site.id, now - 3600e3).first();
    const base = await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE site_id = ? AND start_ts >= ? AND start_ts < ?').bind(site.id, now - 7 * 864e5, now - 3600e3).first();
    const hourlyBaseline = (base.n || 0) / (7 * 24 - 1);
    const threshold = Math.max(min, Math.ceil(hourlyBaseline * mult));
    if (!force && (cur.n || 0) < threshold) continue;
    const key = 'alert_last_' + site.id;
    const last = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
    if (!force && last && now - Number(last.value) < 6 * 3600e3) continue;

    const { results: src } = await env.DB.prepare(
      `SELECT source, ref_url, COUNT(*) AS n FROM sessions WHERE site_id = ? AND start_ts >= ? GROUP BY source, ref_url ORDER BY n DESC LIMIT 3`
    ).bind(site.id, now - 3600e3).all();
    const { results: pages } = await env.DB.prepare(
      `SELECT entry_path, COUNT(*) AS n FROM sessions WHERE site_id = ? AND start_ts >= ? GROUP BY entry_path ORDER BY n DESC LIMIT 3`
    ).bind(site.id, now - 3600e3).all();
    const srcText = src.map((s) => `${s.source}${s.ref_url && s.source !== 'Direct' ? ` (${s.ref_url})` : ''}: ${s.n}`).join(', ') || 'n/a';
    const pageText = pages.map((p) => `${p.entry_path}: ${p.n}`).join(', ') || 'n/a';
    const dash = settings.base_url ? `${settings.base_url}/?site=${site.id}&period=today` : '';
    const text = `📈 Traffic spike on ${site.domain}: ${cur.n || 0} visitors in the last hour (usual ≈ ${Math.round(hourlyBaseline)}/h).\nTop sources: ${srcText}\nLanding pages: ${pageText}${dash ? '\n' + dash : ''}`;
    const errors = [];
    if (settings.alert_webhook) await sendWebhook(settings.alert_webhook, text).catch((e) => errors.push(e.message));
    if (settings.alert_email || settings.report_email) {
      await sendEmail(env, settings, {
        to: settings.alert_email || settings.report_email,
        subject: `Traffic spike on ${site.domain}: ${cur.n || 0} visitors in the last hour`,
        text,
        html: `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5"><p>${text.replace(/\n/g, '<br>')}</p></div>`,
      }).catch((e) => errors.push(e.message));
    }
    await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, String(now)).run();
    sent.push({ site: site.id, visitors: cur.n || 0, threshold, errors });
  }
  return sent;
}

// ---------------- retention ----------------
export async function cleanup(env) {
  const settings = await getSettings(env);
  const days = Math.max(30, Number(settings.retention_days) || 395);
  const cutoff = Date.now() - days * 864e5;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM events WHERE ts < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM sessions WHERE last_ts < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM crawls WHERE ts < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM salts WHERE day < ?').bind(new Date().toISOString().slice(0, 10)),
  ]);
}

// ---------------- weekly report ----------------
const fmtDur = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const arrow = (c) => (c === null || c === undefined ? '' : c > 0 ? `<span style="color:#17699c">▲ ${c}%</span>` : c < 0 ? `<span style="color:#dc2626">▼ ${Math.abs(c)}%</span>` : '<span style="color:#737373">0%</span>');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function table(title, rows, cols) {
  if (!rows.length) return '';
  return `<h3 style="font-size:14px;margin:24px 0 8px">${title}</h3><table style="width:100%;border-collapse:collapse;font-size:14px">${rows
    .map((r) => `<tr>${cols.map((c, i) => `<td style="padding:6px 0;border-bottom:1px solid #eee;${i ? 'text-align:right;font-variant-numeric:tabular-nums' : ''}">${esc(r[c])}</td>`).join('')}</tr>`)
    .join('')}</table>`;
}

export async function buildReport(env, site, settings) {
  const off = tzOffsetMinutes(site.timezone || 'UTC');
  const end = localDayStart(Date.now(), off);
  const P = { from: end - 7 * 864e5, to: end, prevFrom: end - 14 * 864e5, prevTo: end - 7 * 864e5, off, tz: site.timezone, bucket: 'day' };
  const db = env.DB;
  const [ov, sources, pages, gl, ev, cr] = await Promise.all([
    overview(db, site, P, [], true),
    breakdown(db, site, P, [], 'source', 6),
    breakdown(db, site, P, [], 'page', 6),
    goals(db, site, P, []),
    eventsBreakdown(db, site, P, []),
    crawlers(db, site, P),
  ]);
  const k = ov.kpis, c = ov.change;
  const kpi = (label, v, ch) => `<td style="padding:12px;border:1px solid #eee;border-radius:8px;width:25%"><div style="color:#737373;font-size:12px;text-transform:uppercase">${label}</div><div style="font-size:22px;font-weight:700">${v}</div><div style="font-size:12px">${arrow(ch)}</div></td>`;
  const ai = cr.totals.ai_user + cr.totals.ai_search + cr.totals.ai_training;
  const range = `${new Date(P.from + off * 6e4).toISOString().slice(0, 10)} – ${new Date(P.to - 1 + off * 6e4).toISOString().slice(0, 10)}`;
  const link = settings.base_url ? `<p style="margin-top:28px"><a href="${settings.base_url}/?site=${site.id}&period=7d" style="background:#a9ddff;color:#154972;padding:10px 16px;border-radius:8px;text-decoration:none">Open dashboard</a></p>` : '';
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:620px;margin:auto;color:#0a0a0a">
    <h2 style="margin:0">${esc(site.name || site.id)} · weekly report</h2><p style="color:#737373;margin:4px 0 20px">${range} · vs previous 7 days</p>
    <table style="width:100%;border-spacing:6px"><tr>${kpi('Visitors', k.visitors, c.visitors)}${kpi('Pageviews', k.pageviews, c.pageviews)}${kpi('Bounce rate', k.bounce_rate + '%', c.bounce_rate === null ? null : -c.bounce_rate)}${kpi('Visit duration', fmtDur(k.avg_duration), c.avg_duration)}</tr></table>
    ${table('Top sources', sources.map((r) => ({ a: r.name, b: r.visitors + ' visitors' })), ['a', 'b'])}
    ${table('Top pages', pages.map((r) => ({ a: r.name, b: r.pageviews + ' views' })), ['a', 'b'])}
    ${table('Goals', gl.goals.map((g) => ({ a: g.name, b: `${g.visitors} (${g.conversion_rate}%)` })), ['a', 'b'])}
    ${table('Custom events', ev.slice(0, 6).map((e) => ({ a: e.name, b: e.count })), ['a', 'b'])}
    ${ai || cr.totals.search ? `<h3 style="font-size:14px;margin:24px 0 8px">Crawlers</h3><p style="font-size:14px;margin:0">${cr.totals.ai_user} AI user fetches (someone asked an AI about your pages) · ${cr.totals.ai_search + cr.totals.ai_training} AI crawls · ${cr.totals.search} search crawls</p>` : ''}
    ${link}<p style="color:#a3a3a3;font-size:12px;margin-top:28px">Sent by Footfall. Turn this off in Settings.</p></div>`;
  const text = `${site.name || site.id} weekly report (${range})\nVisitors ${k.visitors} (${c.visitors ?? '–'}%), pageviews ${k.pageviews}, bounce ${k.bounce_rate}%, duration ${fmtDur(k.avg_duration)}\nTop sources: ${sources.map((s) => `${s.name} ${s.visitors}`).join(', ')}`;
  return { subject: `${site.name || site.id}: ${k.visitors} visitors this week ${c.visitors ? (c.visitors > 0 ? '▲' : '▼') + Math.abs(c.visitors) + '%' : ''}`.trim(), html, text };
}

export async function sendReports(env, { force = false } = {}) {
  const settings = await getSettings(env);
  if (settings.report_enabled !== '1' && !force) return [];
  const sent = [];
  for (const site of (await getSites(env, true)).values()) {
    const r = await buildReport(env, site, settings);
    await sendEmail(env, settings, { to: settings.report_email, ...r });
    sent.push(site.id);
  }
  return sent;
}

export async function scheduled(event, env) {
  if (event.cron === '0 3 * * *') return cleanup(env);
  if (event.cron === '0 14 * * 1') return sendReports(env);
  return checkSpikes(env);
}
