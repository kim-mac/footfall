// footfall-analytics/server: log search-engine and AI crawler visits (bots don't run JavaScript).
// Works on any runtime with fetch: Cloudflare Pages/Workers, Next.js middleware, Node 18+, Deno, Bun.

const LIKELY_BOT = /bot|crawl|spider|slurp|chatgpt-user|oai-searchbot|claude-user|claude-searchbot|perplexity|duckassist|mistralai-user|google-extended|googleother|meta-external|bytespider|ccbot|cohere|diffbot|youbot|applebot/i;
const SKIP_PATH = /\.(js|mjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm|mp3|wav|json)$/i;

export function isCrawler(userAgent) {
  return !!userAgent && LIKELY_BOT.test(userAgent);
}

/**
 * Send one crawler hit to Footfall. Resolves quickly and never throws.
 * Returns null (and sends nothing) when the request isn't from a crawler.
 * @param {Request | { headers: any, url: string }} request
 * @param {{ host: string, site: string, key: string, status?: number }} opts
 */
export function trackCrawler(request, opts) {
  try {
    const headers = request.headers;
    const ua = typeof headers.get === 'function' ? headers.get('user-agent') : headers['user-agent'];
    if (!isCrawler(ua)) return null;
    const url = new URL(request.url, 'http://x');
    if (SKIP_PATH.test(url.pathname) && !/\/(sitemap|robots|llms)/.test(url.pathname)) return null;
    return fetch(opts.host.replace(/\/+$/, '') + '/api/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Footfall-Key': opts.key },
      body: JSON.stringify({ site: opts.site, ua, path: url.pathname, status: opts.status || null }),
    }).catch(() => null);
  } catch {
    return null;
  }
}

/**
 * Cloudflare Pages Functions middleware. In functions/_middleware.js:
 *   import { footfallCrawlers } from 'footfall-analytics/server';
 *   export const onRequest = footfallCrawlers({ host, site, key });
 */
export function footfallCrawlers(opts) {
  return async (context) => {
    const response = await context.next();
    const p = trackCrawler(context.request, { ...opts, status: response.status });
    if (p) context.waitUntil(p);
    return response;
  };
}

/**
 * Express / Connect middleware:
 *   app.use(expressCrawlers({ host, site, key }))
 */
export function expressCrawlers(opts) {
  return (req, res, next) => {
    res.on('finish', () => {
      trackCrawler({ headers: req.headers, url: req.originalUrl || req.url }, { ...opts, status: res.statusCode });
    });
    next();
  };
}
