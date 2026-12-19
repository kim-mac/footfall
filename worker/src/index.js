import { mcp } from './mcp.js';
import TRACKER from './client/build/t.min.js';
import APP_TEMPLATE from './client/app.html';
import UI_CSS from './client/build/ui.css';
import GEIST from './client/geist.woff2';
import GEIST_MONO from './client/geist-mono.woff2';
import APP_JS from './client/build/app.min.js';
import { createApiKey, login, logout, whoami } from './auth.js';
import { collect, collectCrawl, CORS } from './collect.js';
import { buildReport, checkSpikes, getSettings, putSettings, scheduled, sendEmail, sendWebhook, SETTING_DEFAULTS } from './cron.js';
import { err, json, randomId } from './lib.js';
import { createSite, getSites, invalidateSites, normalizeDomain } from './sites.js';
import { DIMENSIONS, statsRoute } from './stats.js';

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#a9ddff"/><path d="M8 22V16M13 22V10M18 22V13M23 22V7" stroke="#154972" stroke-width="3" stroke-linecap="round"/></svg>`;
const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' };

const APP_HTML = APP_TEMPLATE.replace('/* UI_CSS */', () => UI_CSS);

function page(html, extra = '') {
  return new Response(html.replace('<!--BOOT-->', extra), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY },
  });
}

async function body(request) {
  try { return await request.json(); } catch { return {}; }
}

function publicSite(s, full) {
  const base = { id: s.id, domain: s.domain, name: s.name, timezone: s.timezone, track_returning: !!s.track_returning };
  return full ? { ...base, share_token: s.share_token, ingest_key: s.ingest_key, created_at: s.created_at } : base;
}

async function adminRoutes(request, env, url, parts) {
  const method = request.method;
  const db = env.DB;

  // /api/sites
  if (parts[1] === 'sites' && parts.length === 2) {
    if (method === 'GET') return json([...(await getSites(env, true)).values()].map((s) => publicSite(s, true)));
    if (method === 'POST') {
      try { return json(publicSite(await createSite(env, await body(request)), true), { status: 201 }); }
      catch (e) { return err(400, /UNIQUE/.test(e.message) ? 'A site with that id already exists' : e.message); }
    }
  }
  if (parts[1] === 'sites' && parts[2]) {
    const sites = await getSites(env, true);
    const site = sites.get(parts[2]);
    if (!site) return err(404, 'Site not found');

    if (parts.length === 3 && method === 'PATCH') {
      const b = await body(request);
      const set = [], args = [];
      if (b.name !== undefined) { set.push('name = ?'); args.push(String(b.name).slice(0, 80)); }
      if (b.domain !== undefined) { set.push('domain = ?'); args.push(normalizeDomain(b.domain)); }
      if (b.timezone !== undefined) {
        try { new Intl.DateTimeFormat('en-US', { timeZone: b.timezone }); } catch { return err(400, 'Unknown timezone'); }
        set.push('timezone = ?'); args.push(b.timezone);
      }
      if (b.track_returning !== undefined) { set.push('track_returning = ?'); args.push(b.track_returning ? 1 : 0); }
      if (b.share === 'on' || b.share === 'rotate') { set.push('share_token = ?'); args.push(randomId(22)); }
      if (b.share === 'off') set.push('share_token = NULL');
      if (b.rotate_ingest_key) { set.push('ingest_key = ?'); args.push('ff_ingest_' + randomId(24)); }
      if (set.length) await db.prepare(`UPDATE sites SET ${set.join(', ')} WHERE id = ?`).bind(...args, site.id).run();
      invalidateSites();
      return json(publicSite((await getSites(env, true)).get(site.id), true));
    }
    if (parts.length === 3 && method === 'DELETE') {
      await db.batch([
        db.prepare('DELETE FROM events WHERE site_id = ?').bind(site.id),
        db.prepare('DELETE FROM sessions WHERE site_id = ?').bind(site.id),
        db.prepare('DELETE FROM crawls WHERE site_id = ?').bind(site.id),
        db.prepare('DELETE FROM goals WHERE site_id = ?').bind(site.id),
        db.prepare('DELETE FROM funnels WHERE site_id = ?').bind(site.id),
        db.prepare('DELETE FROM sites WHERE id = ?').bind(site.id),
      ]);
      invalidateSites();
      return json({ ok: true });
    }
    // goals
    if (parts[3] === 'goals') {
      if (method === 'GET') return json((await db.prepare('SELECT * FROM goals WHERE site_id = ? ORDER BY id').bind(site.id).all()).results);
      if (method === 'POST') {
        const b = await body(request);
        const kind = b.kind === 'page' ? 'page' : 'event';
        const match = String(b.match || '').trim().slice(0, 200);
        if (!match) return err(400, kind === 'page' ? 'Enter a page path, e.g. /pricing or /blog/*' : 'Enter an event name');
        const name = String(b.name || (kind === 'page' ? 'Visit ' + match : match)).slice(0, 80);
        await db.prepare('INSERT INTO goals (site_id, name, kind, match, created_at) VALUES (?,?,?,?,?)').bind(site.id, name, kind, match, Date.now()).run();
        return json({ ok: true }, { status: 201 });
      }
      if (method === 'DELETE' && parts[4]) {
        await db.prepare('DELETE FROM goals WHERE id = ? AND site_id = ?').bind(+parts[4], site.id).run();
        return json({ ok: true });
      }
    }
    // funnels
    if (parts[3] === 'funnels') {
      if (method === 'GET') {
        const rows = (await db.prepare('SELECT * FROM funnels WHERE site_id = ? ORDER BY id').bind(site.id).all()).results;
        return json(rows.map((f) => ({ ...f, steps: JSON.parse(f.steps) })));
      }
      if (method === 'POST') {
        const b = await body(request);
        const steps = (Array.isArray(b.steps) ? b.steps : [])
          .map((s) => ({ kind: s.kind === 'event' ? 'event' : 'page', match: String(s.match || '').trim().slice(0, 200), label: s.label ? String(s.label).slice(0, 60) : undefined }))
          .filter((s) => s.match);
        if (steps.length < 2 || steps.length > 8) return err(400, 'A funnel needs 2 to 8 steps');
        await db.prepare('INSERT INTO funnels (site_id, name, steps, created_at) VALUES (?,?,?,?)').bind(site.id, String(b.name || 'Funnel').slice(0, 80), JSON.stringify(steps), Date.now()).run();
        return json({ ok: true }, { status: 201 });
      }
      if (method === 'DELETE' && parts[4]) {
        await db.prepare('DELETE FROM funnels WHERE id = ? AND site_id = ?').bind(+parts[4], site.id).run();
        return json({ ok: true });
      }
    }
    if (parts[3] === 'report-preview' && method === 'GET') {
      const r = await buildReport(env, site, await getSettings(env));
      return new Response(r.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
  }

  // /api/keys
  if (parts[1] === 'keys') {
    if (method === 'GET') return json((await db.prepare('SELECT id, name, prefix, created_at, last_used FROM api_keys ORDER BY id').all()).results);
    if (method === 'POST') return json({ key: await createApiKey(env, (await body(request)).name) }, { status: 201 });
    if (method === 'DELETE' && parts[2]) {
      await db.prepare('DELETE FROM api_keys WHERE id = ?').bind(+parts[2]).run();
      return json({ ok: true });
    }
  }

  // /api/settings
  if (parts[1] === 'settings') {
    if (parts[2] === 'test-email' && method === 'POST') {
      const s = await getSettings(env);
      try {
        await sendEmail(env, s, { to: s.report_email || s.alert_email, subject: 'Footfall test email', text: 'Email delivery works.', html: '<p>Email delivery works. ✅</p>' });
        return json({ ok: true });
      } catch (e) { return err(400, e.message); }
    }
    if (parts[2] === 'test-alert' && method === 'POST') {
      const s = await getSettings(env);
      try {
        if (s.alert_webhook) await sendWebhook(s.alert_webhook, '✅ Footfall test alert: webhook works.');
        else return err(400, 'Add a webhook URL first');
        return json({ ok: true });
      } catch (e) { return err(400, e.message); }
    }
    if (parts[2] === 'send-report' && method === 'POST') {
      try { const { sendReports } = await import('./cron.js'); return json({ sent: await sendReports(env, { force: true }) }); }
      catch (e) { return err(400, e.message); }
    }
    if (method === 'GET') {
      const s = await getSettings(env);
      return json({ ...s, email_provider: env.RESEND_API_KEY ? 'resend' : env.EMAIL ? 'cloudflare' : 'none' });
    }
    if (method === 'PUT') {
      const b = await body(request);
      const patch = {};
      for (const k of Object.keys(SETTING_DEFAULTS)) if (k in b && k !== 'base_url') patch[k] = b[k];
      await putSettings(env, patch);
      return json(await getSettings(env));
    }
  }
  return err(404, 'Not found');
}

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method;

  if (method === 'OPTIONS') return new Response(null, { headers: CORS });

  if (path === '/mcp' || path === '/api/v1/mcp') return mcp(request, env);

  // ---- public: tracker + ingest ----
  if (path === '/t.js' || path === '/script.js') {
    return new Response(TRACKER, {
      headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400', 'Access-Control-Allow-Origin': '*' },
    });
  }
  if (path === '/api/event' && method === 'POST') return collect(request, env);
  if (path === '/api/crawl' && method === 'POST') return collectCrawl(request, env);
  if (path === '/favicon.svg' || path === '/favicon.ico') return new Response(FAVICON, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' } });
  if (path === '/geist.woff2' || path === '/geist-mono.woff2') {
    return new Response(path === '/geist.woff2' ? GEIST : GEIST_MONO, {
      headers: { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=604800' },
    });
  }
  if (path === '/app.js') return new Response(APP_JS, { headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' } });
  if (path === '/api/health') return json({ ok: true });

  // ---- auth ----
  if (path === '/api/login' && method === 'POST') return login(request, env);
  if (path === '/api/logout' && method === 'POST') return logout();

  // ---- pages ----
  if (path === '/' || path === '/login') return page(APP_HTML);
  if (path.startsWith('/share/')) return page(APP_HTML, `<script>window.FOOTFALL_SHARE=${JSON.stringify(path.slice(7).replace(/[^A-Za-z0-9]/g, ''))}</script>`);

  // ---- API ----
  if (!path.startsWith('/api/')) return new Response('Not found', { status: 404 });
  const sites = await getSites(env);
  const who = await whoami(request, env, url, sites);
  if (!who.role) return err(401, 'Not signed in');
  const parts = path.slice(1).split('/').slice(1); // after 'api'
  if (parts[0] === 'v1') parts.shift();

  if (parts[0] === 'me') {
    if (who.role === 'admin') {
      const s = await getSettings(env);
      if (s.base_url !== url.origin) ctx.waitUntil(putSettings(env, { base_url: url.origin }).catch(() => {}));
    }
    const visible = [...sites.values()].filter((s) => who.role !== 'share' || s.id === who.shareSite);
    return json({ role: who.role, sites: visible.map((s) => publicSite(s, false)), dimensions: DIMENSIONS });
  }

  if (parts[0] === 'stats' && parts[1]) {
    const siteId = url.searchParams.get('site') || (who.role === 'share' ? who.shareSite : null);
    if (who.role === 'share' && siteId !== who.shareSite) return err(403, 'Not allowed');
    if (who.role === 'share' && parts[1] === 'export') return err(403, 'Export is not available on shared dashboards');
    const site = sites.get(siteId);
    if (!site) return err(404, 'Unknown site');
    return statsRoute(parts[1], url, env, site);
  }

  if (who.role === 'api' && parts[0] === 'sites' && method === 'GET' && parts.length === 1) {
    return json([...sites.values()].map((s) => publicSite(s, false)));
  }
  if (who.role !== 'admin') return err(403, 'Admin only');
  return adminRoutes(request, env, url, ['', ...parts]);
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx);
    } catch (e) {
      console.error(e);
      return err(500, 'Internal error');
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(scheduled(event, env));
  },
};
