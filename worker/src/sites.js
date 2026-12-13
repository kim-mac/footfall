// Site registry with a short in-memory cache (ingest is hot, sites rarely change).
import { randomId } from './lib.js';

let cache = { at: 0, map: null };
const TTL = 60_000;

export async function getSites(env, fresh = false) {
  if (!fresh && cache.map && Date.now() - cache.at < TTL) return cache.map;
  const { results } = await env.DB.prepare('SELECT * FROM sites ORDER BY created_at').all();
  const map = new Map(results.map((s) => [s.id, s]));
  cache = { at: Date.now(), map };
  return map;
}

export function invalidateSites() {
  cache = { at: 0, map: null };
}

export async function getSite(env, id) {
  if (!id) return null;
  return (await getSites(env)).get(id) || null;
}

export function hostMatches(host, domain) {
  if (!host || !domain) return false;
  host = host.toLowerCase();
  domain = domain.toLowerCase().replace(/^www\./, '');
  return host === domain || host.endsWith('.' + domain);
}

export function normalizeDomain(d) {
  return String(d || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^www\./, '');
}

export async function createSite(env, { id, domain, name, timezone }) {
  id = String(id || '').trim().toLowerCase();
  domain = normalizeDomain(domain);
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) throw new Error('Site id must be lowercase letters, numbers or dashes');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$|^localhost$|\.local$|\.test$/.test(domain)) throw new Error('Enter a valid domain, e.g. example.com');
  await env.DB.prepare(
    'INSERT INTO sites (id, domain, name, timezone, track_returning, share_token, ingest_key, created_at) VALUES (?,?,?,?,0,NULL,?,?)'
  ).bind(id, domain, name || id, timezone || 'UTC', 'tk_ingest_' + randomId(24), Date.now()).run();
  invalidateSites();
  return (await getSites(env, true)).get(id);
}
