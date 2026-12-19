import assert from 'node:assert/strict';

const { BASE_URL, FOOTFALL_KEY } = process.env;
assert(BASE_URL && FOOTFALL_KEY, 'Set BASE_URL and FOOTFALL_KEY');
const endpoint = new URL('/mcp', BASE_URL);
let id = 0;
async function rpc(method, params = {}, key = FOOTFALL_KEY, status = 200) {
  const request = { jsonrpc: '2.0', id: ++id, method, params };
  const response = await fetch(endpoint, {
    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify(request),
  });
  assert.equal(response.status, status);
  const body = await response.json();
  assert.equal(body.jsonrpc, '2.0');
  if (status === 401) {
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    assert(body.error);
    return;
  }
  assert.equal(body.id, request.id);
  assert(!body.error, body.error?.message);
  return body.result;
}

const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } });
assert.equal(init.serverInfo.name, 'footfall');
assert.equal(init.protocolVersion, '2025-06-18');
console.log('PASS initialize', init.protocolVersion);
const notification = await fetch(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + FOOTFALL_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
assert.equal(notification.status, 202);
assert.equal(await notification.text(), '');
const expected = [
  'list_sites', 'get_overview', 'get_breakdown', 'get_tool_usage', 'get_events', 'get_event_properties',
  'get_goals', 'list_funnels', 'get_funnel', 'get_journeys', 'get_web_vitals', 'get_ai_crawlers',
  'get_returning_visitors', 'get_realtime', 'get_snapshot', 'compare_periods',
];
const { tools } = await rpc('tools/list');
for (const name of expected) assert(tools.some(t => t.name === name && t.description && t.inputSchema.type === 'object'), name);
console.log('PASS tools/list', tools.length);

let site;
async function call(name, args = {}) {
  const r = await rpc('tools/call', { name, arguments: { site, ...args } });
  assert(!r.isError, r.content[0].text);
  assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent);
  return r.structuredContent;
}
const [first] = (await call('list_sites')).sites;
assert(first, 'Seed at least one site');
site = first.id;
const snapshot = await call('get_snapshot');
assert(snapshot.kpis && snapshot.change && snapshot.sources.length <= 5 && snapshot.tool_usage.length <= 8);
console.log('PASS get_snapshot');
const sources = await call('get_breakdown', { dimension: 'source' });
assert.equal(sources.dimension, 'source');
assert(sources.results.every(row => Number.isInteger(row.visitors)));
console.log('PASS get_breakdown(source)');
const usage = await call('get_tool_usage');
assert.equal(usage.by, 'page');
assert(usage.results.every(row => Number.isInteger(row.users)));
console.log('PASS get_tool_usage');

// Anchor the previous week at the start of the site's seven-day dashboard period.
const start = snapshot.period.from;
const format = new Intl.DateTimeFormat('sv-SE', { timeZone: first.timezone || 'UTC' });
const day = n => format.format(new Date(start - n * 86400000 + 43200000));
const comparison = await call('compare_periods', {
  period_a: { period: '7d' }, period_b: { period: 'custom', from: day(7), to: day(1) },
});
assert.equal(comparison.period_b.to, comparison.period_a.from);
const { a, b, delta } = comparison.kpis.visitors;
assert.equal(delta, a - b);
assert(Array.isArray(comparison.sources.risers) && Array.isArray(comparison.pages.fallers));
assert.equal(comparison.tool_usage.metric, 'users');
console.log('PASS compare_periods (7d vs previous 7d)');
await rpc('ping', {}, 'footfall_invalid', 401);
console.log('PASS invalid key (401)');
assert.equal((await rpc('tools/call', { name: 'unknown_tool' })).isError, true);
console.log('PASS unknown tool (isError)');
