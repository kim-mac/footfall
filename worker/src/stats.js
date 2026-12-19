// Read side: every dashboard panel and public API endpoint.
import { csvEscape, err, json, localDayStart, tzOffsetMinutes } from './lib.js';

const DAY = 864e5;

// ---------------- period + filters ----------------
export function parsePeriod(url, site) {
  const tz = site.timezone || 'UTC';
  const off = tzOffsetMinutes(tz);
  const now = Date.now();
  const today = localDayStart(now, off);
  const p = url.searchParams.get('period') || '7d';
  let from, to = now, label = p;
  const parseDay = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) - off * 60000 : null;
  };
  switch (p) {
    case 'today': from = today; break;
    case 'yesterday': from = today - DAY; to = today; break;
    case '24h': from = now - DAY; break;
    case '30d': from = today - 29 * DAY; break;
    case '90d': from = today - 89 * DAY; break;
    case '6mo': from = today - 182 * DAY; break;
    case '12mo': from = today - 364 * DAY; break;
    case 'all': from = 0; break;
    case 'custom': {
      from = parseDay(url.searchParams.get('from'));
      const t = parseDay(url.searchParams.get('to'));
      if (from === null || t === null || t < from) throw new Error('Custom period needs from/to as YYYY-MM-DD');
      to = Math.min(now, t + DAY);
      break;
    }
    default: from = today - 6 * DAY; label = '7d';
  }
  if (p === 'all') from = Number(url.searchParams.get('_first')) || now - 365 * DAY;
  const span = Math.max(to - from, 3600e3);
  const bucket = span <= 2 * DAY + 3600e3 ? 'hour' : span <= 92 * DAY ? 'day' : 'month';
  return { from, to, prevFrom: from - span, prevTo: from, off, tz, bucket, label: p === 'custom' ? 'custom' : label };
}

// dimension -> sessions column
const SESSION_DIMS = {
  source: 's.source', ref: 's.ref_host', referrer: 's.ref_url', utm_source: 's.utm_source', medium: 's.utm_medium',
  campaign: 's.utm_campaign', content: 's.utm_content', term: 's.utm_term', country: 's.country', region: 's.region',
  city: 's.city', device: 's.device', browser: 's.browser', os: 's.os', screen: 's.screen', lang: 's.lang',
  entry: 's.entry_path', exit: 's.exit_path', returning: 's.is_returning',
};
export const DIMENSIONS = [...Object.keys(SESSION_DIMS), 'page'];

export function parseFilters(url) {
  const f = [];
  for (const [k, v] of url.searchParams) {
    if (!k.startsWith('f_')) continue;
    const dim = k.slice(2);
    if (dim in SESSION_DIMS || dim === 'page' || dim === 'event') f.push({ dim, value: v });
  }
  return f;
}

// Conditions on the session alias `s`. `pageMode`: 'exists' (session visited page) or 'event' (event row path match).
function filterSql(filters, pageMode = 'exists') {
  const where = [], params = [];
  for (const { dim, value } of filters) {
    const neg = value.startsWith('!');
    const v = neg ? value.slice(1) : value;
    if (dim === 'page') {
      const op = v.includes('*') ? 'GLOB' : '=';
      if (pageMode === 'event') where.push(`${neg ? 'NOT ' : ''}(e.path ${op} ?)`);
      else where.push(`${neg ? 'NOT ' : ''}EXISTS (SELECT 1 FROM events pe WHERE pe.session_id = s.id AND pe.type = 'pageview' AND pe.path ${op} ?)`);
      params.push(v);
    } else if (dim === 'event') {
      where.push(`${neg ? 'NOT ' : ''}EXISTS (SELECT 1 FROM events ee WHERE ee.session_id = s.id AND ee.type = 'event' AND ee.name = ?)`);
      params.push(v);
    } else {
      const col = SESSION_DIMS[dim];
      if (v === '(none)') where.push(`${col} IS ${neg ? 'NOT ' : ''}NULL`);
      else if (dim === 'returning') { where.push(`${col} ${neg ? '!=' : '='} ?`); params.push(v === '1' || v === 'Returning' ? 1 : 0); }
      else { where.push(`${neg ? '(' + col + ' IS NULL OR ' + col + ' != ?)' : col + ' = ?'}`); params.push(v); }
    }
  }
  return { sql: where.length ? ' AND ' + where.join(' AND ') : '', params };
}

function bucketExpr(bucket, col, off) {
  const fmt = bucket === 'hour' ? '%Y-%m-%d %H:00' : bucket === 'day' ? '%Y-%m-%d' : '%Y-%m';
  return `strftime('${fmt}', (${col} / 1000) + ${Math.round(off * 60)}, 'unixepoch')`;
}

function bucketKeys(bucket, from, to, off) {
  const keys = [];
  const fmt = (ms) => {
    const s = new Date(ms + off * 60000).toISOString();
    return bucket === 'hour' ? s.slice(0, 13).replace('T', ' ') + ':00' : bucket === 'day' ? s.slice(0, 10) : s.slice(0, 7);
  };
  const step = bucket === 'hour' ? 3600e3 : DAY;
  let t = from;
  let guard = 0;
  while (t < to && guard++ < 5000) {
    const k = fmt(t);
    if (keys[keys.length - 1] !== k) keys.push(k);
    t += step;
  }
  const last = fmt(to - 1);
  if (keys[keys.length - 1] !== last) keys.push(last);
  return keys;
}

const all = (db, sql, params) => db.prepare(sql).bind(...params).all().then((r) => r.results);
const first = (db, sql, params) => db.prepare(sql).bind(...params).first();
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

// ---------------- overview ----------------
async function kpis(db, site, from, to, filters) {
  const fs = filterSql(filters);
  const s = await first(
    db,
    `SELECT COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS visitors, COUNT(*) AS visits,
       SUM(CASE WHEN s.pageviews <= 1 AND s.events = 0 THEN 1 ELSE 0 END) AS bounces,
       AVG(s.duration_ms) AS avg_duration
     FROM sessions s WHERE s.site_id = ? AND s.start_ts >= ? AND s.start_ts < ?${fs.sql}`,
    [site.id, from, to, ...fs.params]
  );
  const fe = filterSql(filters, 'event');
  const e = await first(
    db,
    `SELECT SUM(e.type = 'pageview') AS pageviews, SUM(e.type = 'event' AND e.name NOT IN ('JS Error','404')) AS events
     FROM events e JOIN sessions s ON s.id = e.session_id
     WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ?${fe.sql}`,
    [site.id, from, to, ...fe.params]
  );
  const visits = s.visits || 0;
  const pageviews = e.pageviews || 0;
  return {
    visitors: s.visitors || 0,
    visits,
    pageviews,
    views_per_visit: visits ? Math.round((pageviews / visits) * 100) / 100 : 0,
    bounce_rate: pct(s.bounces || 0, visits),
    avg_duration: Math.round((s.avg_duration || 0) / 1000),
    events: e.events || 0,
  };
}

async function series(db, site, from, to, filters, P) {
  const fs = filterSql(filters);
  const fe = filterSql(filters, 'event');
  const [sv, ev] = await Promise.all([
    all(db, `SELECT ${bucketExpr(P.bucket, 's.start_ts', P.off)} AS t, COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS visitors, COUNT(*) AS visits,
               SUM(CASE WHEN s.pageviews <= 1 AND s.events = 0 THEN 1 ELSE 0 END) AS bounces, AVG(s.duration_ms) AS dur
             FROM sessions s WHERE s.site_id = ? AND s.start_ts >= ? AND s.start_ts < ?${fs.sql} GROUP BY t`, [site.id, from, to, ...fs.params]),
    all(db, `SELECT ${bucketExpr(P.bucket, 'e.ts', P.off)} AS t, COUNT(*) AS pageviews
             FROM events e JOIN sessions s ON s.id = e.session_id
             WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ? AND e.type = 'pageview'${fe.sql} GROUP BY t`, [site.id, from, to, ...fe.params]),
  ]);
  const sm = Object.fromEntries(sv.map((r) => [r.t, r]));
  const em = Object.fromEntries(ev.map((r) => [r.t, r]));
  return bucketKeys(P.bucket, from, to, P.off).map((t) => {
    const a = sm[t] || {}, b = em[t] || {};
    return {
      t, visitors: a.visitors || 0, visits: a.visits || 0, pageviews: b.pageviews || 0,
      bounce_rate: pct(a.bounces || 0, a.visits || 0), avg_duration: Math.round((a.dur || 0) / 1000),
    };
  });
}

export async function overview(db, site, P, filters, compare = true) {
  const [cur, prev, s, ps] = await Promise.all([
    kpis(db, site, P.from, P.to, filters),
    compare ? kpis(db, site, P.prevFrom, P.prevTo, filters) : null,
    series(db, site, P.from, P.to, filters, P),
    compare ? series(db, site, P.prevFrom, P.prevTo, filters, P) : null,
  ]);
  const change = {};
  if (prev) for (const k of Object.keys(cur)) change[k] = prev[k] ? Math.round(((cur[k] - prev[k]) / prev[k]) * 1000) / 10 : cur[k] ? null : 0;
  return { period: { from: P.from, to: P.to, bucket: P.bucket, timezone: P.tz }, kpis: cur, previous: prev, change, series: s, previous_series: ps };
}

// ---------------- breakdowns ----------------
export async function breakdown(db, site, P, filters, dim, limit = 10, offset = 0, search = '') {
  limit = Math.min(Math.max(1, limit | 0), 1000);
  offset = Math.max(0, offset | 0);
  if (dim === 'page') {
    const fe = filterSql(filters, 'event');
    const q = search ? ' AND e.path LIKE ?' : '';
    const rows = await all(
      db,
      `SELECT e.path AS name, COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS visitors, COUNT(*) AS pageviews,
         AVG(NULLIF(e.duration_ms, 0)) AS avg_time, AVG(NULLIF(e.scroll, 0)) AS avg_scroll
       FROM events e JOIN sessions s ON s.id = e.session_id
       WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ? AND e.type = 'pageview'${fe.sql}${q}
       GROUP BY e.path ORDER BY pageviews DESC LIMIT ${limit} OFFSET ${offset}`,
      [site.id, P.from, P.to, ...fe.params, ...(search ? ['%' + search + '%'] : [])]
    );
    return rows.map((r) => ({ name: r.name, visitors: r.visitors, pageviews: r.pageviews, avg_time: Math.round((r.avg_time || 0) / 1000), avg_scroll: Math.round(r.avg_scroll || 0) }));
  }
  const col = SESSION_DIMS[dim];
  if (!col) throw new Error('Unknown dimension: ' + dim);
  const fs = filterSql(filters);
  const label = dim === 'returning' ? "CASE s.is_returning WHEN 1 THEN 'Returning' ELSE 'New' END" : col;
  const q = search ? ` AND ${col} LIKE ?` : '';
  const nonNull = ['source', 'device', 'browser', 'os', 'entry', 'exit', 'returning'].includes(dim) ? '' : ` AND ${col} IS NOT NULL AND ${col} != ''`;
  const rows = await all(
    db,
    `SELECT ${label} AS name, COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS visitors, COUNT(*) AS visits,
       SUM(CASE WHEN s.pageviews <= 1 AND s.events = 0 THEN 1 ELSE 0 END) AS bounces, AVG(s.duration_ms) AS dur, SUM(s.pageviews) AS pageviews
     FROM sessions s WHERE s.site_id = ? AND s.start_ts >= ? AND s.start_ts < ?${fs.sql}${nonNull}${q}
     GROUP BY ${label} ORDER BY visitors DESC, visits DESC LIMIT ${limit} OFFSET ${offset}`,
    [site.id, P.from, P.to, ...fs.params, ...(search ? ['%' + search + '%'] : [])]
  );
  return rows.map((r) => ({
    name: r.name ?? '(none)', visitors: r.visitors, visits: r.visits, pageviews: r.pageviews,
    bounce_rate: pct(r.bounces, r.visits), avg_duration: Math.round((r.dur || 0) / 1000),
  }));
}

// ---------------- custom events + props ----------------
export async function eventsBreakdown(db, site, P, filters) {
  const fe = filterSql(filters, 'event');
  const total = await first(db, `SELECT COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS v FROM sessions s WHERE s.site_id = ? AND s.start_ts >= ? AND s.start_ts < ?${filterSql(filters).sql}`, [site.id, P.from, P.to, ...filterSql(filters).params]);
  const rows = await all(
    db,
    `SELECT e.name AS name, COUNT(*) AS count, COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS visitors
     FROM events e JOIN sessions s ON s.id = e.session_id
     WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ? AND e.type = 'event'${fe.sql}
     GROUP BY e.name ORDER BY count DESC LIMIT 100`,
    [site.id, P.from, P.to, ...fe.params]
  );
  return rows.map((r) => ({ ...r, conversion_rate: pct(r.visitors, total.v || 0) }));
}

export async function props(db, site, P, filters, name) {
  const fe = filterSql(filters, 'event');
  return all(
    db,
    `SELECT j.key AS prop, CAST(j.value AS TEXT) AS value, COUNT(*) AS count, COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS visitors
     FROM events e JOIN sessions s ON s.id = e.session_id, json_each(e.props) j
     WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ? AND e.type = 'event' AND e.name = ? AND e.props IS NOT NULL${fe.sql}
     GROUP BY j.key, j.value ORDER BY count DESC LIMIT 200`,
    [site.id, P.from, P.to, name, ...fe.params]
  );
}

// ---------------- goals ----------------
export async function goals(db, site, P, filters) {
  const list = await all(db, 'SELECT * FROM goals WHERE site_id = ? ORDER BY id', [site.id]);
  if (!list.length) return { goals: [] };
  const fs = filterSql(filters);
  const total = await first(db, `SELECT COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS v FROM sessions s WHERE s.site_id = ? AND s.start_ts >= ? AND s.start_ts < ?${fs.sql}`, [site.id, P.from, P.to, ...fs.params]);
  const fe = filterSql(filters, 'event');
  const out = await Promise.all(
    list.map(async (g) => {
      const cond = g.kind === 'event' ? "e.type = 'event' AND e.name = ?" : `e.type = 'pageview' AND e.path ${g.match.includes('*') ? 'GLOB' : '='} ?`;
      const r = await first(
        db,
        `SELECT COUNT(*) AS completions, COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS visitors
         FROM events e JOIN sessions s ON s.id = e.session_id
         WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ? AND ${cond}${fe.sql}`,
        [site.id, P.from, P.to, g.match, ...fe.params]
      );
      return { id: g.id, name: g.name, kind: g.kind, match: g.match, visitors: r.visitors || 0, completions: r.completions || 0, conversion_rate: pct(r.visitors || 0, total.v || 0) };
    })
  );
  return { total_visitors: total.v || 0, goals: out };
}

// ---------------- funnels ----------------
export async function listFunnels(db, site) {
  const rows = (await db.prepare('SELECT id, name, steps FROM funnels WHERE site_id = ? ORDER BY id').bind(site.id).all()).results;
  return rows.map((f) => ({ ...f, steps: JSON.parse(f.steps) }));
}

function stepMatches(step, row) {
  if (step.kind === 'event') return row.type === 'event' && row.name === step.match;
  if (row.type !== 'pageview') return false;
  if (!step.match.includes('*')) return row.path === step.match;
  const re = new RegExp('^' + step.match.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
  return re.test(row.path);
}

export async function funnel(db, site, P, filters, id) {
  const f = await first(db, 'SELECT * FROM funnels WHERE id = ? AND site_id = ?', [id, site.id]);
  if (!f) throw new Error('Funnel not found');
  const steps = JSON.parse(f.steps);
  const fs = filterSql(filters);
  const conds = [], params = [];
  for (const st of steps) {
    if (st.kind === 'event') { conds.push("(e.type = 'event' AND e.name = ?)"); params.push(st.match); }
    else { conds.push(`(e.type = 'pageview' AND e.path ${st.match.includes('*') ? 'GLOB' : '='} ?)`); params.push(st.match); }
  }
  const rows = await all(
    db,
    `SELECT e.session_id AS sid, e.type, e.name, e.path FROM events e JOIN sessions s ON s.id = e.session_id
     WHERE s.site_id = ? AND s.start_ts >= ? AND s.start_ts < ?${fs.sql} AND (${conds.join(' OR ')})
     ORDER BY e.session_id, e.ts LIMIT 500000`,
    [site.id, P.from, P.to, ...fs.params, ...params]
  );
  const reached = steps.map(() => 0);
  let cur = null, idx = 0;
  const finish = () => { for (let i = 0; i < idx; i++) reached[i]++; };
  for (const r of rows) {
    if (r.sid !== cur) { if (cur !== null) finish(); cur = r.sid; idx = 0; }
    if (idx < steps.length && stepMatches(steps[idx], r)) idx++;
  }
  if (cur !== null) finish();
  const top = reached[0] || 0;
  return {
    id: f.id, name: f.name,
    steps: steps.map((st, i) => ({
      label: st.label || st.match, kind: st.kind, match: st.match, visits: reached[i],
      conversion: pct(reached[i], top), dropoff: i ? reached[i - 1] - reached[i] : 0, dropoff_rate: i ? pct(reached[i - 1] - reached[i], reached[i - 1]) : 0,
    })),
    conversion_rate: pct(reached[steps.length - 1] || 0, top),
  };
}

// ---------------- journeys ----------------
export async function journeys(db, site, P, filters, fromPath) {
  const fs = filterSql(filters);
  const rows = await all(
    db,
    `SELECT e.session_id AS sid, e.path FROM events e JOIN sessions s ON s.id = e.session_id
     WHERE s.site_id = ? AND s.start_ts >= ? AND s.start_ts < ?${fs.sql} AND e.type = 'pageview'
     ORDER BY e.session_id, e.ts LIMIT 400000`,
    [site.id, P.from, P.to, ...fs.params]
  );
  const paths = new Map(), next = new Map(), prev = new Map();
  let sid = null, seq = [];
  let sessions = 0;
  const done = () => {
    if (!seq.length) return;
    sessions++;
    const key = (seq.length > 5 ? seq.slice(0, 5).concat('…') : seq).join(' → ');
    paths.set(key, (paths.get(key) || 0) + 1);
    if (fromPath) {
      seq.forEach((p, i) => {
        if (p !== fromPath) return;
        const n = seq[i + 1] || '(exit)';
        next.set(n, (next.get(n) || 0) + 1);
        const b = i ? seq[i - 1] : '(entrance)';
        prev.set(b, (prev.get(b) || 0) + 1);
      });
    }
  };
  for (const r of rows) {
    if (r.sid !== sid) { done(); sid = r.sid; seq = []; }
    if (seq[seq.length - 1] !== r.path) seq.push(r.path);
  }
  done();
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, visits]) => ({ name, visits, share: pct(visits, sessions) }));
  return { sessions, paths: top(paths, 25), ...(fromPath ? { from: fromPath, next: top(next, 15), previous: top(prev, 15) } : {}) };
}

// ---------------- tool usage (which pages / tools people actually use) ----------------
// "Used" = any interaction event (custom events + downloads) fired on that page.
const NOT_USAGE = "('JS Error','404','Outbound Link')";
export async function tools(db, site, P, filters, by = 'page', limit = 15) {
  limit = Math.min(Math.max(1, limit | 0), 200);
  const fe = filterSql(filters, 'event');
  const vid = 'COALESCE(s.uid, s.visitor)';
  const base = `FROM events e JOIN sessions s ON s.id = e.session_id WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ?${fe.sql}`;
  const args = [site.id, P.from, P.to, ...fe.params];
  if (by === 'tool') {
    // group by the `tool` property sent with events, e.g. footfall('convert_done', { tool: 'png-to-jpg' })
    const rows = await all(db,
      `SELECT json_extract(e.props, '$.tool') AS name, COUNT(*) AS uses, COUNT(DISTINCT ${vid}) AS users, COUNT(DISTINCT e.path) AS pages
       ${base} AND e.type = 'event' AND e.name NOT IN ${NOT_USAGE} AND json_extract(e.props, '$.tool') IS NOT NULL
       GROUP BY name ORDER BY users DESC, uses DESC LIMIT ${limit}`, args);
    return { by, results: rows.map((r) => ({ ...r, uses_per_user: r.users ? Math.round((r.uses / r.users) * 10) / 10 : 0 })) };
  }
  const [pv, used] = await Promise.all([
    all(db, `SELECT e.path AS name, COUNT(*) AS views, COUNT(DISTINCT ${vid}) AS visitors, AVG(NULLIF(e.duration_ms, 0)) AS avg_ms, SUM(COALESCE(e.duration_ms, 0)) AS total_ms
             ${base} AND e.type = 'pageview' GROUP BY e.path`, args),
    all(db, `SELECT e.path AS name, COUNT(*) AS uses, COUNT(DISTINCT ${vid}) AS users
             ${base} AND e.type = 'event' AND e.name NOT IN ${NOT_USAGE} GROUP BY e.path`, args),
  ]);
  const um = Object.fromEntries(used.map((u) => [u.name, u]));
  const rows = pv.map((r) => {
    const u = um[r.name] || { uses: 0, users: 0 };
    return {
      name: r.name, visitors: r.visitors, views: r.views, users: u.users, uses: u.uses,
      conversion_rate: pct(u.users, r.visitors), avg_time: Math.round((r.avg_ms || 0) / 1000), total_time: Math.round((r.total_ms || 0) / 1000),
    };
  });
  rows.sort((a, b) => b.users - a.users || b.visitors - a.visitors);
  return { by, results: rows.slice(0, limit) };
}

// ---------------- web vitals ----------------
const THRESH = { lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25], fcp: [1800, 3000], ttfb: [800, 1800] };
function p75(arr) {
  if (!arr.length) return null;
  const a = arr.slice().sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(a.length * 0.75))];
}
function rate(metric, v) {
  if (v === null) return null;
  const [g, p] = THRESH[metric];
  return v <= g ? 'good' : v <= p ? 'needs-improvement' : 'poor';
}

export async function vitals(db, site, P, filters) {
  const fe = filterSql(filters, 'event');
  const rows = await all(
    db,
    `SELECT e.path, s.device, e.lcp, e.inp, e.cls, e.fcp, e.ttfb FROM events e JOIN sessions s ON s.id = e.session_id
     WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ? AND e.type = 'pageview'${fe.sql}
       AND (e.lcp IS NOT NULL OR e.inp IS NOT NULL OR e.cls IS NOT NULL OR e.fcp IS NOT NULL OR e.ttfb IS NOT NULL)
     LIMIT 300000`,
    [site.id, P.from, P.to, ...fe.params]
  );
  const summarize = (list) => {
    const out = { samples: list.length };
    for (const m of Object.keys(THRESH)) {
      const vals = list.map((r) => r[m]).filter((v) => v !== null && v !== undefined);
      const v = p75(vals);
      const dist = { good: 0, 'needs-improvement': 0, poor: 0 };
      vals.forEach((x) => dist[rate(m, x)]++);
      out[m] = { p75: v === null ? null : m === 'cls' ? Math.round(v * 1000) / 1000 : Math.round(v), rating: rate(m, v), samples: vals.length,
        good: pct(dist.good, vals.length), needs_improvement: pct(dist['needs-improvement'], vals.length), poor: pct(dist.poor, vals.length) };
    }
    return out;
  };
  const group = (key) => {
    const m = new Map();
    rows.forEach((r) => { const k = r[key] || '(none)'; if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 30).map(([name, list]) => ({ name, ...summarize(list) }));
  };
  return { overall: summarize(rows), pages: group('path'), devices: group('device'), thresholds: THRESH };
}

// ---------------- AI + search crawlers ----------------
export async function crawlers(db, site, P) {
  const W = 'site_id = ? AND ts >= ? AND ts < ?';
  const args = [site.id, P.from, P.to];
  const [kinds, bots, pages, ser] = await Promise.all([
    all(db, `SELECT kind, COUNT(*) AS hits FROM crawls WHERE ${W} GROUP BY kind`, args),
    all(db, `SELECT bot, owner, kind, COUNT(*) AS hits, COUNT(DISTINCT path) AS pages, MAX(ts) AS last_seen FROM crawls WHERE ${W} GROUP BY bot ORDER BY hits DESC LIMIT 50`, args),
    all(db, `SELECT path AS name, COUNT(*) AS hits, SUM(kind = 'ai_user') AS ai_user, SUM(kind IN ('ai_search','ai_training')) AS ai_crawl, SUM(kind = 'search') AS search
             FROM crawls WHERE ${W} GROUP BY path ORDER BY hits DESC LIMIT 50`, args),
    all(db, `SELECT ${bucketExpr(P.bucket, 'ts', P.off)} AS t, SUM(kind LIKE 'ai_%') AS ai, SUM(kind = 'search') AS search, SUM(kind = 'other') AS other FROM crawls WHERE ${W} GROUP BY t`, args),
  ]);
  const sm = Object.fromEntries(ser.map((r) => [r.t, r]));
  const totals = Object.fromEntries(kinds.map((k) => [k.kind, k.hits]));
  return {
    bucket: P.bucket,
    totals: { ai_user: totals.ai_user || 0, ai_search: totals.ai_search || 0, ai_training: totals.ai_training || 0, search: totals.search || 0, other: totals.other || 0 },
    bots, pages,
    series: bucketKeys(P.bucket, P.from, P.to, P.off).map((t) => ({ t, ai: sm[t]?.ai || 0, search: sm[t]?.search || 0, other: sm[t]?.other || 0 })),
  };
}

// ---------------- returning visitors ----------------
export async function retention(db, site, P, filters) {
  const fs = filterSql(filters);
  const base = `FROM sessions s WHERE s.site_id = ? AND s.start_ts >= ? AND s.start_ts < ?${fs.sql}`;
  const args = [site.id, P.from, P.to, ...fs.params];
  const [split, loyalty, ser, tracked, gaps] = await Promise.all([
    all(db, `SELECT s.is_returning AS r, COUNT(DISTINCT COALESCE(s.uid, s.visitor)) AS visitors, COUNT(*) AS visits, AVG(s.duration_ms) AS dur, AVG(s.pageviews) AS ppv ${base} GROUP BY s.is_returning`, args),
    all(db, `SELECT n, COUNT(*) AS visitors FROM (SELECT s.uid, COUNT(*) AS n ${base} AND s.uid IS NOT NULL GROUP BY s.uid) GROUP BY n ORDER BY n`, args),
    all(db, `SELECT ${bucketExpr(P.bucket, 's.start_ts', P.off)} AS t, SUM(s.is_returning) AS ret, COUNT(*) AS visits ${base} GROUP BY t`, args),
    first(db, `SELECT COUNT(*) AS n ${base} AND s.uid IS NOT NULL`, args),
    // time since the same visitor's previous visit, for returning visits in range
    all(db, `SELECT CASE WHEN gap < 86400000 THEN 'Same day' WHEN gap < 7 * 86400000 THEN '1–7 days' WHEN gap < 30 * 86400000 THEN '7–30 days' ELSE '30+ days' END AS name, COUNT(*) AS visits
             FROM (SELECT s.start_ts - (SELECT MAX(p.start_ts) FROM sessions p WHERE p.site_id = s.site_id AND p.uid = s.uid AND p.start_ts < s.start_ts) AS gap
                   ${base} AND s.uid IS NOT NULL AND s.is_returning = 1)
             WHERE gap IS NOT NULL GROUP BY name`, args),
  ]);
  const get = (r) => split.find((x) => x.r === r) || { visitors: 0, visits: 0, dur: 0, ppv: 0 };
  const nw = get(0), rt = get(1);
  const buckets = { '1': 0, '2': 0, '3-5': 0, '6-10': 0, '11+': 0 };
  loyalty.forEach(({ n, visitors }) => { buckets[n === 1 ? '1' : n === 2 ? '2' : n <= 5 ? '3-5' : n <= 10 ? '6-10' : '11+'] += visitors; });
  const sm = Object.fromEntries(ser.map((r) => [r.t, r]));
  return {
    enabled: !!site.track_returning,
    tracked_visits: tracked.n || 0,
    new: { visitors: nw.visitors, visits: nw.visits, avg_duration: Math.round((nw.dur || 0) / 1000), views_per_visit: Math.round((nw.ppv || 0) * 10) / 10 },
    returning: { visitors: rt.visitors, visits: rt.visits, avg_duration: Math.round((rt.dur || 0) / 1000), views_per_visit: Math.round((rt.ppv || 0) * 10) / 10 },
    returning_visit_share: pct(rt.visits, nw.visits + rt.visits),
    visits_per_visitor: Object.entries(buckets).map(([name, visitors]) => ({ name, visitors })),
    came_back_after: ['Same day', '1–7 days', '7–30 days', '30+ days'].map((name) => ({ name, visits: (gaps.find((g) => g.name === name) || {}).visits || 0 })),
    series: bucketKeys(P.bucket, P.from, P.to, P.off).map((t) => ({ t, returning: sm[t]?.ret || 0, visits: sm[t]?.visits || 0, share: pct(sm[t]?.ret || 0, sm[t]?.visits || 0) })),
  };
}

// ---------------- realtime ----------------
export async function realtime(db, site) {
  const since = Date.now() - 5 * 60e3;
  const [active, pages, sources, countries, feed, perMin] = await Promise.all([
    first(db, 'SELECT COUNT(DISTINCT visitor) AS n FROM sessions WHERE site_id = ? AND last_ts >= ?', [site.id, since]),
    all(db, `SELECT s.exit_path AS name, COUNT(*) AS visitors FROM sessions s WHERE s.site_id = ? AND s.last_ts >= ? GROUP BY s.exit_path ORDER BY visitors DESC LIMIT 10`, [site.id, since]),
    all(db, `SELECT s.source AS name, COUNT(*) AS visitors FROM sessions s WHERE s.site_id = ? AND s.last_ts >= ? GROUP BY s.source ORDER BY visitors DESC LIMIT 10`, [site.id, since]),
    all(db, `SELECT s.country AS name, COUNT(*) AS visitors FROM sessions s WHERE s.site_id = ? AND s.last_ts >= ? AND s.country IS NOT NULL GROUP BY s.country ORDER BY visitors DESC LIMIT 10`, [site.id, since]),
    all(db, `SELECT e.ts, e.type, e.name, e.path, s.country, s.city, s.source, s.device, s.browser FROM events e JOIN sessions s ON s.id = e.session_id
             WHERE e.site_id = ? AND e.ts >= ? ORDER BY e.ts DESC LIMIT 40`, [site.id, Date.now() - 30 * 60e3]),
    all(db, `SELECT CAST((? - ts) / 60000 AS INTEGER) AS ago, COUNT(*) AS pageviews FROM events WHERE site_id = ? AND ts >= ? AND type = 'pageview' GROUP BY ago`, [Date.now(), site.id, Date.now() - 30 * 60e3]),
  ]);
  const minutes = Array.from({ length: 30 }, (_, i) => ({ ago: 29 - i, pageviews: 0 }));
  perMin.forEach((r) => { if (r.ago >= 0 && r.ago < 30) minutes[29 - r.ago].pageviews = r.pageviews; });
  return { active: active.n || 0, pages, sources, countries, feed, minutes };
}

// ---------------- CSV export ----------------
export async function exportCsv(db, site, P, filters, kind) {
  const fs = filterSql(filters);
  let cols, rows;
  if (kind === 'sessions') {
    cols = ['id', 'start', 'end', 'pageviews', 'events', 'duration_s', 'entry_path', 'exit_path', 'source', 'ref_host', 'utm_source', 'utm_medium', 'utm_campaign', 'country', 'region', 'city', 'device', 'browser', 'os', 'returning'];
    rows = await all(db, `SELECT s.id, s.start_ts, s.last_ts, s.pageviews, s.events, s.duration_ms, s.entry_path, s.exit_path, s.source, s.ref_host, s.utm_source, s.utm_medium, s.utm_campaign, s.country, s.region, s.city, s.device, s.browser, s.os, s.is_returning
      FROM sessions s WHERE s.site_id = ? AND s.start_ts >= ? AND s.start_ts < ?${fs.sql} ORDER BY s.start_ts LIMIT 500000`, [site.id, P.from, P.to, ...fs.params]);
    rows = rows.map((r) => [r.id, new Date(r.start_ts).toISOString(), new Date(r.last_ts).toISOString(), r.pageviews, r.events, Math.round(r.duration_ms / 1000), r.entry_path, r.exit_path, r.source, r.ref_host, r.utm_source, r.utm_medium, r.utm_campaign, r.country, r.region, r.city, r.device, r.browser, r.os, r.is_returning]);
  } else {
    const fe = filterSql(filters, 'event');
    const typ = kind === 'pageviews' ? " AND e.type = 'pageview'" : kind === 'events' ? " AND e.type = 'event'" : '';
    cols = ['time', 'session_id', 'type', 'name', 'path', 'time_on_page_s', 'scroll', 'lcp', 'inp', 'cls', 'props', 'source', 'country', 'device', 'browser'];
    rows = await all(db, `SELECT e.ts, e.session_id, e.type, e.name, e.path, e.duration_ms, e.scroll, e.lcp, e.inp, e.cls, e.props, s.source, s.country, s.device, s.browser
      FROM events e JOIN sessions s ON s.id = e.session_id WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ?${typ}${fe.sql} ORDER BY e.ts LIMIT 500000`, [site.id, P.from, P.to, ...fe.params]);
    rows = rows.map((r) => [new Date(r.ts).toISOString(), r.session_id, r.type, r.name, r.path, r.duration_ms ? Math.round(r.duration_ms / 1000) : '', r.scroll, r.lcp, r.inp, r.cls, r.props, r.source, r.country, r.device, r.browser]);
  }
  const body = [cols.join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
  return new Response(body, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="footfall-${site.id}-${kind}-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}

// ---------------- router for /api/stats/* and /api/v1/stats/* ----------------
export async function statsRoute(name, url, env, site) {
  const db = env.DB;
  let P;
  try { P = parsePeriod(url, site); } catch (e) { return err(400, e.message); }
  const filters = parseFilters(url);
  const sp = url.searchParams;
  try {
    switch (name) {
      case 'overview': return json(await overview(db, site, P, filters, sp.get('compare') !== 'false'));
      case 'breakdown': return json({ dimension: sp.get('dim'), results: await breakdown(db, site, P, filters, sp.get('dim') || 'source', +sp.get('limit') || 10, +sp.get('offset') || 0, sp.get('search') || '') });
      case 'events': return json({ results: await eventsBreakdown(db, site, P, filters) });
      case 'props': return json({ event: sp.get('name'), results: await props(db, site, P, filters, sp.get('name') || '') });
      case 'goals': return json(await goals(db, site, P, filters));
      case 'funnel': return json(await funnel(db, site, P, filters, +sp.get('id')));
      case 'journeys': return json(await journeys(db, site, P, filters, sp.get('from') || ''));
      case 'tools': return json(await tools(db, site, P, filters, sp.get('by') === 'tool' ? 'tool' : 'page', +sp.get('limit') || 15));
      case 'vitals': return json(await vitals(db, site, P, filters));
      case 'crawlers': return json(await crawlers(db, site, P));
      case 'retention': return json(await retention(db, site, P, filters));
      case 'realtime': return json(await realtime(db, site));
      case 'funnels': return json(await listFunnels(db, site));
      case 'export': return exportCsv(db, site, P, filters, ['sessions', 'pageviews', 'events', 'all'].includes(sp.get('kind')) ? sp.get('kind') : 'sessions');
      default: return err(404, 'Unknown stats endpoint');
    }
  } catch (e) {
    return err(400, e.message);
  }
}
