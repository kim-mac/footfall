// Shared helpers: hashing, ids, user-agent parsing, source + crawler classification.

export const enc = new TextEncoder();

export async function sha256hex(str, bytes = 32) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(str));
  return [...new Uint8Array(buf)].slice(0, bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomId(len = 16) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}

export const json = (data, init = {}) =>
  new Response(JSON.stringify(data), { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } });

export const err = (status, message) => json({ error: message }, { status });

export function clip(v, n) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, n) : null;
}

// ---------- bots (dropped from browser tracking) ----------
export const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|embedly|quora link|whatsapp|telegram|discord|preview|headless|phantom|puppeteer|playwright|selenium|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl|wget|python|httpclient|axios|node-fetch|undici|go-http|java\/|okhttp|scrapy|ahrefs|semrush|mj12|dotbot|petal|bytespider|gptbot|chatgpt-user|oai-searchbot|claude|anthropic|perplexity|ccbot|amazonbot|applebot|yandex|baidu|google-inspectiontool|duckassist|meta-external|cohere|diffbot|timpibot|imagesift/i;

// ---------- crawlers (server-side logging) ----------
// [pattern, display name, owner, kind]
const CRAWLERS = [
  [/ChatGPT-User/i, 'ChatGPT-User', 'OpenAI', 'ai_user'],
  [/OAI-SearchBot/i, 'OAI-SearchBot', 'OpenAI', 'ai_search'],
  [/GPTBot/i, 'GPTBot', 'OpenAI', 'ai_training'],
  [/Claude-User/i, 'Claude-User', 'Anthropic', 'ai_user'],
  [/Claude-SearchBot/i, 'Claude-SearchBot', 'Anthropic', 'ai_search'],
  [/ClaudeBot|anthropic-ai/i, 'ClaudeBot', 'Anthropic', 'ai_training'],
  [/Perplexity-User/i, 'Perplexity-User', 'Perplexity', 'ai_user'],
  [/PerplexityBot/i, 'PerplexityBot', 'Perplexity', 'ai_search'],
  [/DuckAssistBot/i, 'DuckAssistBot', 'DuckDuckGo', 'ai_search'],
  [/MistralAI-User/i, 'MistralAI-User', 'Mistral', 'ai_user'],
  [/Google-Extended|GoogleOther/i, 'GoogleOther', 'Google', 'ai_training'],
  [/meta-externalagent/i, 'Meta-ExternalAgent', 'Meta', 'ai_training'],
  [/meta-externalfetcher/i, 'Meta-ExternalFetcher', 'Meta', 'ai_user'],
  [/Applebot-Extended/i, 'Applebot-Extended', 'Apple', 'ai_training'],
  [/Bytespider/i, 'Bytespider', 'ByteDance', 'ai_training'],
  [/CCBot/i, 'CCBot', 'Common Crawl', 'ai_training'],
  [/Amazonbot/i, 'Amazonbot', 'Amazon', 'ai_training'],
  [/cohere-ai|cohere-training/i, 'Cohere', 'Cohere', 'ai_training'],
  [/Diffbot/i, 'Diffbot', 'Diffbot', 'ai_training'],
  [/YouBot/i, 'YouBot', 'You.com', 'ai_search'],
  [/Googlebot/i, 'Googlebot', 'Google', 'search'],
  [/bingbot/i, 'Bingbot', 'Microsoft', 'search'],
  [/Applebot/i, 'Applebot', 'Apple', 'search'],
  [/DuckDuckBot/i, 'DuckDuckBot', 'DuckDuckGo', 'search'],
  [/YandexBot/i, 'YandexBot', 'Yandex', 'search'],
  [/Baiduspider/i, 'Baiduspider', 'Baidu', 'search'],
];

export function classifyCrawler(ua) {
  for (const [re, bot, owner, kind] of CRAWLERS) if (re.test(ua)) return { bot, owner, kind };
  if (/bot|crawl|spider/i.test(ua)) {
    const m = ua.match(/([A-Za-z0-9._-]*(?:bot|crawler|spider)[A-Za-z0-9._-]*)/i);
    return { bot: m ? m[1].slice(0, 40) : 'Other bot', owner: null, kind: 'other' };
  }
  return null;
}

// ---------- traffic sources ----------
const SOURCES = [
  [/(^|\.)(t\.co|x\.com|twitter\.com)$/, 'X'],
  [/(^|\.)(chatgpt\.com|chat\.openai\.com)$/, 'ChatGPT'],
  [/(^|\.)perplexity\.ai$/, 'Perplexity'],
  [/(^|\.)claude\.ai$/, 'Claude'],
  [/(^|\.)gemini\.google\.com$/, 'Gemini'],
  [/(^|\.)copilot\.microsoft\.com$/, 'Copilot'],
  [/(^|\.)chat\.deepseek\.com$/, 'DeepSeek'],
  [/(^|\.)(grok\.com)$/, 'Grok'],
  [/(^|\.)phind\.com$/, 'Phind'],
  [/(^|\.)you\.com$/, 'You.com'],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android\.googlequicksearchbox$/, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)search\.brave\.com$/, 'Brave Search'],
  [/(^|\.)yahoo\.[a-z.]+$/, 'Yahoo'],
  [/(^|\.)ecosia\.org$/, 'Ecosia'],
  [/(^|\.)yandex\.[a-z.]+$/, 'Yandex'],
  [/(^|\.)baidu\.com$/, 'Baidu'],
  [/(^|\.)(reddit\.com|redd\.it)$/, 'Reddit'],
  [/(^|\.)news\.ycombinator\.com$/, 'Hacker News'],
  [/(^|\.)producthunt\.com$/, 'Product Hunt'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'LinkedIn'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'Facebook'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)threads\.(net|com)$/, 'Threads'],
  [/(^|\.)bsky\.app$/, 'Bluesky'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)pinterest\.[a-z.]+$/, 'Pinterest'],
  [/(^|\.)github\.com$/, 'GitHub'],
  [/(^|\.)(discord\.com|discordapp\.com)$/, 'Discord'],
  [/(^|\.)(t\.me|telegram\.org)$/, 'Telegram'],
  [/(^|\.)medium\.com$/, 'Medium'],
  [/(^|\.)dev\.to$/, 'DEV'],
  [/(^|\.)indiehackers\.com$/, 'Indie Hackers'],
  [/(^|\.)(mail\.google\.com|outlook\.live\.com|outlook\.office\.com)$|^com\.google\.android\.gm$/, 'Email'],
];

const UTM_ALIASES = {
  x: 'X', twitter: 'X', 'x.com': 'X', chatgpt: 'ChatGPT', 'chatgpt.com': 'ChatGPT', openai: 'ChatGPT',
  perplexity: 'Perplexity', claude: 'Claude', gemini: 'Gemini', reddit: 'Reddit', google: 'Google',
  bing: 'Bing', linkedin: 'LinkedIn', facebook: 'Facebook', fb: 'Facebook', instagram: 'Instagram', ig: 'Instagram',
  youtube: 'YouTube', yt: 'YouTube', tiktok: 'TikTok', producthunt: 'Product Hunt', ph: 'Product Hunt',
  hn: 'Hacker News', hackernews: 'Hacker News', github: 'GitHub', newsletter: 'Newsletter', email: 'Email',
  threads: 'Threads', bluesky: 'Bluesky', discord: 'Discord',
};

export function classifySource(refHost, utmSource) {
  if (utmSource) return UTM_ALIASES[utmSource.toLowerCase()] || utmSource;
  if (!refHost) return 'Direct';
  for (const [re, name] of SOURCES) if (re.test(refHost)) return name;
  return refHost.replace(/^www\./, '');
}

// ---------- user agent ----------
export function parseUA(ua, width) {
  let browser = 'Other', os = 'Other';
  if (/Edg(e|A|iOS)?\//.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/.test(ua)) browser = 'Samsung Internet';
  else if (/Brave/.test(ua)) browser = 'Brave';
  else if (/Vivaldi/.test(ua)) browser = 'Vivaldi';
  else if (/YaBrowser/.test(ua)) browser = 'Yandex';
  else if (/Firefox\/|FxiOS/.test(ua)) browser = 'Firefox';
  else if (/Chrome\/|CriOS/.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  if (/Windows/.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
  else if (/Linux/.test(ua)) os = 'Linux';
  let device = 'Desktop';
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) device = 'Tablet';
  else if (/Mobi|iPhone|Android/.test(ua)) device = 'Mobile';
  else if (width && width < 768) device = 'Mobile';
  return { browser, os, device };
}

export function screenBucket(w) {
  if (!w) return null;
  if (w < 576) return 'Phone';
  if (w < 992) return 'Tablet';
  if (w < 1440) return 'Laptop';
  return 'Desktop';
}

// ---------- time ----------
export function tzOffsetMinutes(timeZone, at = Date.now()) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const p = Object.fromEntries(dtf.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    return Math.round((asUTC - at) / 60000);
  } catch {
    return 0;
  }
}

// start of the local day containing `ms`, as a UTC timestamp
export function localDayStart(ms, offsetMin) {
  const local = new Date(ms + offsetMin * 60000);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offsetMin * 60000;
}

export function globToLike(pattern) {
  // '/images/*' -> SQLite GLOB pattern (case-sensitive, * and ? wildcards)
  return String(pattern || '').replace(/[[\]]/g, '');
}

export function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
