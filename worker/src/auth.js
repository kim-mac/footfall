// Dashboard login (signed cookie), API keys, and public share tokens.
import { enc, randomId, sha256hex } from './lib.js';

const COOKIE = 'footfall_auth';
const MAX_AGE = 30 * 864e5;

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const secretOf = (env) => env.SESSION_SECRET || env.DASHBOARD_PASSWORD;

export async function login(request, env) {
  if (!env.DASHBOARD_PASSWORD) return new Response(JSON.stringify({ error: 'DASHBOARD_PASSWORD is not set' }), { status: 500 });
  let body = {};
  try { body = await request.json(); } catch {}
  const okPass = safeEqual(await sha256hex(String(body.password || '')), await sha256hex(env.DASHBOARD_PASSWORD));
  if (!okPass) {
    await new Promise((r) => setTimeout(r, 700)); // slow down guessing
    return new Response(JSON.stringify({ error: 'Wrong password' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  }
  const exp = Date.now() + MAX_AGE;
  const token = `${exp}.${await hmac(secretOf(env), 'login:' + exp)}`;
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE / 1000}${secure}` },
  });
}

export function logout() {
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` },
  });
}

async function cookieValid(request, env) {
  if (!secretOf(env)) return false;
  const m = (request.headers.get('Cookie') || '').match(new RegExp(COOKIE + '=([^;]+)'));
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, await hmac(secretOf(env), 'login:' + exp));
}

export async function apiKeyValid(request, env) {
  const h = request.headers.get('Authorization') || '';
  const m = h.match(/^Bearer\s+(footfall_[A-Za-z0-9]+)$/);
  if (!m) return false;
  const hash = await sha256hex(m[1]);
  const row = await env.DB.prepare('SELECT id FROM api_keys WHERE key_hash = ?').bind(hash).first();
  if (!row) return false;
  await env.DB.prepare('UPDATE api_keys SET last_used = ? WHERE id = ?').bind(Date.now(), row.id).run();
  return true;
}

// Returns { role: 'admin' | 'api' | 'share' | null, shareSite?: id }
export async function whoami(request, env, url, sitesMap) {
  if (await cookieValid(request, env)) return { role: 'admin' };
  if (await apiKeyValid(request, env)) return { role: 'api' };
  const share = url.searchParams.get('share');
  if (share) {
    for (const s of sitesMap.values()) if (s.share_token && safeEqual(s.share_token, share)) return { role: 'share', shareSite: s.id };
  }
  return { role: null };
}

export async function createApiKey(env, name) {
  const key = 'footfall_' + randomId(32);
  await env.DB.prepare('INSERT INTO api_keys (name, prefix, key_hash, created_at) VALUES (?,?,?,?)')
    .bind(String(name || 'API key').slice(0, 60), key.slice(0, 12), await sha256hex(key), Date.now()).run();
  return key;
}
