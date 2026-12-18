// Generates realistic demo data for local development:
//   node scripts/seed.mjs > /tmp/seed.sql && npx wrangler d1 execute footfall --local --file /tmp/seed.sql
const SITE = process.argv[2] || 'demo';
const DOMAIN = process.argv[3] || 'demo.example';
const DAYS = 30;
let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const wpick = (pairs) => { const t = pairs.reduce((a, p) => a + p[1], 0); let r = rnd() * t; for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs[0][0]; };
const id = (n = 16) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(rnd() * 36)]).join('');
const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

const sources = [
  [{ source: 'Google', ref: 'www.google.com' }, 30], [{ source: 'Direct', ref: null }, 22], [{ source: 'X', ref: 't.co' }, 14],
  [{ source: 'ChatGPT', ref: 'chatgpt.com' }, 8], [{ source: 'Reddit', ref: 'www.reddit.com', url: 'www.reddit.com/r/software' }, 7],
  [{ source: 'Perplexity', ref: 'www.perplexity.ai' }, 4], [{ source: 'Bing', ref: 'www.bing.com' }, 4], [{ source: 'DuckDuckGo', ref: 'duckduckgo.com' }, 3],
  [{ source: 'Hacker News', ref: 'news.ycombinator.com' }, 2], [{ source: 'GitHub', ref: 'github.com' }, 2], [{ source: 'Claude', ref: 'claude.ai' }, 1.5],
  [{ source: 'X', ref: 't.co', utm: ['x', 'social', 'launch'] }, 3],
];
const geo = [[['US', 'Texas', 'Dallas'], 18], [['US', 'California', 'San Francisco'], 10], [['US', 'New York', 'New York'], 8], [['IN', 'Karnataka', 'Bengaluru'], 12], [['IN', 'Maharashtra', 'Mumbai'], 6], [['GB', 'England', 'London'], 8], [['DE', 'Berlin', 'Berlin'], 6], [['CA', 'Ontario', 'Toronto'], 5], [['BR', 'São Paulo', 'São Paulo'], 4], [['FR', 'Île-de-France', 'Paris'], 4], [['NG', 'Lagos', 'Lagos'], 3], [['JP', 'Tokyo', 'Tokyo'], 3], [['AU', 'New South Wales', 'Sydney'], 3]];
const tech = [[['Desktop', 'Chrome', 'Windows', 'Desktop'], 30], [['Desktop', 'Chrome', 'macOS', 'Laptop'], 12], [['Desktop', 'Safari', 'macOS', 'Laptop'], 8], [['Desktop', 'Edge', 'Windows', 'Laptop'], 8], [['Desktop', 'Firefox', 'Windows', 'Desktop'], 5], [['Mobile', 'Safari', 'iOS', 'Phone'], 16], [['Mobile', 'Chrome', 'Android', 'Phone'], 15], [['Tablet', 'Safari', 'iOS', 'Tablet'], 3]];
const flows = [
  [['/', '/images', '/images/convert'], 18], [['/images/remove-background'], 14], [['/', '/pdf', '/pdf/merge'], 10], [['/pdf/merge'], 9],
  [['/video/compress'], 8], [['/'], 12], [['/', '/audio', '/audio/trim'], 5], [['/images/convert', '/images/resize'], 6], [['/blog/png-vs-webp'], 5], [['/', '/about'], 3],
];
const toolEvent = { '/images/convert': 'convert_done', '/images/remove-background': 'bg_removed', '/pdf/merge': 'pdf_merged', '/video/compress': 'convert_done', '/audio/trim': 'convert_done', '/images/resize': 'convert_done' };

const out = [];
out.push(`INSERT OR IGNORE INTO sites (id, domain, name, timezone, track_returning, share_token, ingest_key, created_at) VALUES (${q(SITE)}, ${q(DOMAIN)}, ${q(SITE === 'filekit' ? 'FileKit' : 'Demo')}, 'America/Chicago', 1, NULL, 'ff_ingest_demo', ${Date.now() - DAYS * 864e5});`);
out.push(`INSERT OR IGNORE INTO goals (site_id, name, kind, match, created_at) VALUES (${q(SITE)}, 'Converted a file', 'event', 'convert_done', 0), (${q(SITE)}, 'Downloaded a result', 'event', 'File Download', 0), (${q(SITE)}, 'Visited a PDF tool', 'page', '/pdf/*', 0);`);
out.push(`INSERT OR IGNORE INTO funnels (site_id, name, steps, created_at) VALUES (${q(SITE)}, 'Home to converted image', ${q(JSON.stringify([{ kind: 'page', match: '/' }, { kind: 'page', match: '/images*' }, { kind: 'event', match: 'convert_done' }, { kind: 'event', match: 'File Download' }]))}, 0);`);

const uids = Array.from({ length: 900 }, () => id(12));
const seenUid = new Set();
const now = Date.now();
let rows = 0;
for (let d = DAYS; d >= 0; d--) {
  const growth = 1 + (DAYS - d) / DAYS;
  const spike = d === 9 ? 3.2 : 1;
  const sessionsToday = Math.round((60 + rnd() * 30) * growth * spike * (new Date(now - d * 864e5).getUTCDay() % 6 === 0 ? 0.75 : 1));
  for (let i = 0; i < sessionsToday; i++) {
    const hour = wpick([[2, 1], [5, 1], [9, 3], [11, 4], [14, 5], [16, 5], [18, 4], [20, 3], [22, 2]]);
    let start = now - d * 864e5 - (now % 864e5) + hour * 3600e3 + Math.floor(rnd() * 3600e3);
    if (start > now - 60e3) start = now - Math.floor(rnd() * 3 * 3600e3) - 60e3;
    let src = wpick(sources);
    if (d === 9 && rnd() < 0.6) src = { source: 'X', ref: 't.co' };
    const [cc, region, city] = wpick(geo);
    const [device, browser, os, screen] = wpick(tech);
    const flow = wpick(flows);
    const sid = id(16), visitor = id(20);
    const uid = rnd() < 0.85 ? pick(uids) : null;
    const returning = uid && seenUid.has(uid) ? 1 : 0;
    if (uid) seenUid.add(uid);
    let t = start, evCount = 0, dur = 0;
    const evRows = [];
    const bounce = flow.length === 1 && rnd() < 0.55;
    flow.forEach((path, idx) => {
      const engaged = Math.round(bounce ? 4000 + rnd() * 20000 : 12000 + rnd() * 120000);
      dur += engaged;
      const lcp = idx === 0 ? Math.round(device === 'Mobile' ? 1400 + rnd() * 2600 : 700 + rnd() * 1800) : null;
      const inp = idx === 0 && rnd() < 0.7 ? Math.round(40 + rnd() * (path.includes('video') ? 420 : 220)) : null;
      const cls = idx === 0 ? Math.round(rnd() * (path === '/' ? 0.18 : 0.06) * 1000) / 1000 : null;
      const fcp = idx === 0 ? Math.round((lcp || 1000) * 0.7) : null;
      const ttfb = idx === 0 ? Math.round(60 + rnd() * 400) : null;
      evRows.push(`(${q(SITE)}, ${q(sid)}, ${q(visitor)}, ${t}, 'pageview', NULL, ${q(path)}, ${q(id(12))}, ${engaged}, ${Math.round(30 + rnd() * 70)}, ${q(lcp)}, ${q(inp)}, ${q(cls)}, ${q(fcp)}, ${q(ttfb)}, NULL)`);
      if (!bounce && toolEvent[path] && rnd() < 0.72) {
        t += Math.round(engaged * 0.7);
        const fmt = pick(['png-to-jpg', 'heic-to-jpg', 'webp-to-png', 'jpg-to-pdf', 'mp4-compress']);
        evRows.push(`(${q(SITE)}, ${q(sid)}, ${q(visitor)}, ${t}, 'event', ${q(toolEvent[path])}, ${q(path)}, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ${q(JSON.stringify({ tool: fmt, files: 1 + Math.floor(rnd() * 4) }))})`);
        evCount++;
        if (rnd() < 0.8) {
          t += 3000;
          evRows.push(`(${q(SITE)}, ${q(sid)}, ${q(visitor)}, ${t}, 'event', 'File Download', ${q(path)}, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ${q(JSON.stringify({ url: path + '/result.' + fmt.split('-').pop() }))})`);
          evCount++;
        }
      }
      if (rnd() < 0.03) evRows.push(`(${q(SITE)}, ${q(sid)}, ${q(visitor)}, ${t + 500}, 'event', 'JS Error', ${q(path)}, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ${q(JSON.stringify({ message: "Cannot read properties of undefined (reading 'width')", source: '/assets/index.js:1' }))})`);
      if (rnd() < 0.04) { evRows.push(`(${q(SITE)}, ${q(sid)}, ${q(visitor)}, ${t + 800}, 'event', 'Outbound Link', ${q(path)}, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ${q(JSON.stringify({ url: 'github.com/kim-mac/filekit' }))})`); evCount++; }
      t += engaged + 2000;
    });
    const utm = src.utm || [null, null, null];
    out.push(`INSERT INTO sessions (id, site_id, visitor, uid, is_returning, start_ts, last_ts, pageviews, events, duration_ms, entry_path, exit_path, source, ref_host, ref_url, utm_source, utm_medium, utm_campaign, country, region, city, device, browser, os, screen, lang) VALUES (${[sid, SITE, visitor, uid, returning, start, t, flow.length, evCount, dur, flow[0], flow[flow.length - 1], src.source, src.ref, src.url || src.ref, utm[0], utm[1], utm[2], cc, region, city, device, browser, os, screen, 'en'].map(q).join(', ')});`);
    out.push(`INSERT INTO events (site_id, session_id, visitor, ts, type, name, path, pid, duration_ms, scroll, lcp, inp, cls, fcp, ttfb, props) VALUES ${evRows.join(', ')};`);
    rows++;
  }
  // crawler hits
  const bots = [['ChatGPT-User', 'OpenAI', 'ai_user', 6], ['OAI-SearchBot', 'OpenAI', 'ai_search', 5], ['GPTBot', 'OpenAI', 'ai_training', 8], ['ClaudeBot', 'Anthropic', 'ai_training', 5], ['Claude-User', 'Anthropic', 'ai_user', 2], ['PerplexityBot', 'Perplexity', 'ai_search', 4], ['Perplexity-User', 'Perplexity', 'ai_user', 3], ['Googlebot', 'Google', 'search', 25], ['Bingbot', 'Microsoft', 'search', 10], ['Bytespider', 'ByteDance', 'ai_training', 3]];
  const crawlRows = [];
  for (const [bot, owner, kind, rate] of bots) {
    const n = Math.round(rate * (0.5 + rnd()) * growth);
    for (let k = 0; k < n; k++) crawlRows.push(`(${q(SITE)}, ${Math.min(now - 1000, now - d * 864e5 - Math.floor(rnd() * 864e5))}, ${q(bot)}, ${q(owner)}, ${q(kind)}, ${q(pick(['/', '/images/convert', '/images/remove-background', '/pdf/merge', '/video/compress', '/blog/png-vs-webp', '/sitemap.xml']))}, 200)`);
  }
  if (crawlRows.length) out.push(`INSERT INTO crawls (site_id, ts, bot, owner, kind, path, status) VALUES ${crawlRows.join(', ')};`);
}
process.stdout.write(out.join('\n') + '\n');
process.stderr.write(`seeded ${rows} sessions for ${SITE}\n`);
