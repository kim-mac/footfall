// Ingest: pageviews, events, engagement/vitals updates, and server-side crawler hits.
import { BOT_UA, classifyCrawler, classifySource, clip, parseUA, randomId, screenBucket, sha256hex } from './lib.js';
import { getSite, hostMatches } from './sites.js';

const SESSION_GAP_MS = 30 * 60 * 1000;
const MAX_HITS_PER_SESSION = 3000;
// Events that should not count as interaction (so they don't affect bounce rate)
const PASSIVE_EVENTS = new Set(['JS Error', '404']);

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Footfall-Key',
  'Access-Control-Max-Age': '86400',
};
const ok = () => new Response(null, { status: 202, headers: CORS });
const bad = (status, msg) => new Response(msg, { status, headers: CORS });

let saltCache = { day: '', salt: '' };
async function dailySalt(env) {
  const day = new Date().toISOString().slice(0, 10);
  if (saltCache.day === day) return saltCache.salt;
  const fresh = randomId(32);
  await env.DB.prepare('INSERT OR IGNORE INTO salts (day, salt) VALUES (?, ?)').bind(day, fresh).run();
  const row = await env.DB.prepare('SELECT salt FROM salts WHERE day = ?').bind(day).first();
  // Yesterday's salt is destroyed, so old visitor hashes can never be recomputed or linked.
  await env.DB.prepare('DELETE FROM salts WHERE day < ?').bind(day).run();
  saltCache = { day, salt: row.salt };
  return row.salt;
}

function cleanProps(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const out = {};
  let n = 0;
  for (const [k, v] of Object.entries(d)) {
    if (n++ >= 20) break;
    if (v === null || v === undefined) continue;
    const key = String(k).slice(0, 40);
    out[key] = typeof v === 'number' || typeof v === 'boolean' ? v : String(v).slice(0, 200);
  }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

function cleanPath(p) {
  let s = String(p || '/').slice(0, 300);
  if (!s.startsWith('/')) s = '/' + s;
  return s.length > 1 ? s.replace(/\/+$/, '') || '/' : s;
}

const num = (v, max) => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= max ? v : null);

export async function collect(request, env) {
  const ua = request.headers.get('User-Agent') || '';
  if (!ua || BOT_UA.test(ua)) return ok();

  let b;
  try {
    const text = await request.text();
    if (text.length > 8192) return bad(413, 'too large');
    b = JSON.parse(text);
  } catch {
    return bad(400, 'bad json');
  }

  const site = await getSite(env, b.s);
  if (!site) return bad(400, 'unknown site');

  const origin = request.headers.get('Origin') || request.headers.get('Referer') || '';
  let originHost = '';
  try { originHost = new URL(origin).hostname; } catch {}
  if (env.ALLOW_ANY_ORIGIN !== 'true' && !hostMatches(originHost, site.domain)) return bad(403, 'origin not allowed');

  const now = Date.now();
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '0.0.0.0';
  const salt = await dailySalt(env);
  const visitor = await sha256hex(salt + site.id + ip + ua, 10);
  const db = env.DB;

  // ---- engagement / vitals update for an existing pageview ----
  if (b.t === 'engage') {
    const pid = clip(b.i, 32);
    if (!pid) return ok();
    const row = await db.prepare('SELECT id, session_id, duration_ms FROM events WHERE pid = ? AND site_id = ? AND visitor = ?').bind(pid, site.id, visitor).first();
    if (!row) return ok();
    const engaged = Math.round(num(b.e, 6 * 3600 * 1000) ?? 0);
    const delta = Math.max(0, engaged - (row.duration_ms || 0));
    const v = b.v || {};
    await db.batch([
      db.prepare(
        `UPDATE events SET duration_ms = MAX(COALESCE(duration_ms,0), ?), scroll = MAX(COALESCE(scroll,0), ?),
           lcp = COALESCE(?, lcp), inp = COALESCE(?, inp), cls = COALESCE(?, cls), fcp = COALESCE(?, fcp), ttfb = COALESCE(?, ttfb)
         WHERE id = ?`
      ).bind(engaged, Math.round(num(b.sc, 100) ?? 0), num(v.lcp, 120000), num(v.inp, 60000), num(v.cls, 100), num(v.fcp, 120000), num(v.ttfb, 120000), row.id),
      db.prepare('UPDATE sessions SET duration_ms = duration_ms + ?, last_ts = MAX(last_ts, ?) WHERE id = ?').bind(delta, now, row.session_id),
    ]);
    return ok();
  }

  const type = b.t === 'event' ? 'event' : 'pageview';
  const path = cleanPath(b.p);
  const name = type === 'event' ? clip(b.n, 64) || 'event' : null;
  const props = type === 'event' ? cleanProps(b.d) : null;
  const pid = type === 'pageview' ? clip(b.i, 32) || randomId(12) : null;

  let session = await db
    .prepare('SELECT id, pageviews, events FROM sessions WHERE site_id = ? AND visitor = ? AND last_ts > ? ORDER BY last_ts DESC LIMIT 1')
    .bind(site.id, visitor, now - SESSION_GAP_MS)
    .first();

  const stmts = [];
  if (!session) {
    let refUrl = '', refHost = '';
    try {
      if (b.r) {
        const u = new URL(String(b.r));
        refHost = u.hostname.toLowerCase();
        refUrl = (u.hostname + u.pathname).slice(0, 300);
      }
    } catch {}
    if (hostMatches(refHost, site.domain)) { refHost = ''; refUrl = ''; }
    const qs = new URLSearchParams(String(b.q || ''));
    const utm = {
      source: clip(qs.get('utm_source') || qs.get('ref') || qs.get('source'), 64),
      medium: clip(qs.get('utm_medium'), 64),
      campaign: clip(qs.get('utm_campaign'), 100),
      content: clip(qs.get('utm_content'), 100),
      term: clip(qs.get('utm_term'), 100),
    };
    const width = Number(b.w) || 0;
    const { browser, os, device } = parseUA(ua, width);
    const cf = request.cf || {};

    let uid = null, isReturning = 0;
    if (site.track_returning && b.u) {
      uid = await sha256hex(site.id + ':' + clip(b.u, 64), 12);
      const seen = await db.prepare('SELECT 1 FROM sessions WHERE site_id = ? AND uid = ? LIMIT 1').bind(site.id, uid).first();
      isReturning = seen ? 1 : 0;
    }

    session = { id: randomId(16), pageviews: 0, events: 0 };
    stmts.push(
      db.prepare(
        `INSERT INTO sessions (id, site_id, visitor, uid, is_returning, start_ts, last_ts, pageviews, events, duration_ms, entry_path, exit_path,
          source, ref_host, ref_url, utm_source, utm_medium, utm_campaign, utm_content, utm_term, country, region, city, device, browser, os, screen, lang)
         VALUES (?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        session.id, site.id, visitor, uid, isReturning, now, now,
        type === 'pageview' ? 1 : 0,
        type === 'event' && !PASSIVE_EVENTS.has(name) ? 1 : 0,
        path, path,
        classifySource(refHost, utm.source), refHost || null, refUrl || null,
        utm.source, utm.medium, utm.campaign, utm.content, utm.term,
        cf.country || null, clip(cf.region, 64), clip(cf.city, 64),
        device, browser, os, screenBucket(width), clip(String(b.l || '').split('-')[0], 8)
      )
    );
  } else {
    if (session.pageviews + session.events > MAX_HITS_PER_SESSION) return ok();
    if (type === 'pageview') {
      stmts.push(db.prepare('UPDATE sessions SET pageviews = pageviews + 1, last_ts = ?, exit_path = ? WHERE id = ?').bind(now, path, session.id));
    } else {
      const interactive = PASSIVE_EVENTS.has(name) ? 0 : 1;
      stmts.push(db.prepare('UPDATE sessions SET events = events + ?, last_ts = ? WHERE id = ?').bind(interactive, now, session.id));
    }
  }

  stmts.push(
    db.prepare('INSERT INTO events (site_id, session_id, visitor, ts, type, name, path, pid, props) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(site.id, session.id, visitor, now, type, name, path, pid, props)
  );
  await db.batch(stmts);
  return ok();
}

// Server-side crawler log: POST /api/crawl  { site, ua, path, status }  with header X-Footfall-Key: <site ingest key>
export async function collectCrawl(request, env) {
  let b;
  try { b = await request.json(); } catch { return bad(400, 'bad json'); }
  const site = await getSite(env, b.site);
  if (!site || request.headers.get('X-Footfall-Key') !== site.ingest_key) return bad(401, 'bad key');
  const hits = Array.isArray(b.hits) ? b.hits.slice(0, 100) : [b];
  const stmts = [];
  for (const h of hits) {
    const c = classifyCrawler(String(h.ua || ''));
    if (!c) continue;
    stmts.push(
      env.DB.prepare('INSERT INTO crawls (site_id, ts, bot, owner, kind, path, status) VALUES (?,?,?,?,?,?,?)')
        .bind(site.id, Number(h.ts) || Date.now(), c.bot, c.owner, c.kind, cleanPath(h.path), Number(h.status) || null)
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  return new Response(JSON.stringify({ logged: stmts.length }), { headers: { 'Content-Type': 'application/json', ...CORS } });
}
