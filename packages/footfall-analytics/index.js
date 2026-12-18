// footfall-analytics: browser helpers. Loads the tracker script from your Footfall instance.

let loaded = false;

function queue() {
  if (typeof window === 'undefined') return null;
  if (!window.footfall) {
    const stub = function () { (stub.q = stub.q || []).push(arguments); };
    window.footfall = stub;
  }
  return window.footfall;
}

/**
 * Load Footfall on the page. Safe to call more than once and during SSR (no-op on the server).
 * @param {{ host: string, site: string, returning?: boolean, auto?: string | false, hash?: boolean, dev?: boolean }} opts
 */
export function init(opts) {
  if (typeof document === 'undefined' || loaded) return;
  if (!opts || !opts.host || !opts.site) throw new Error('footfall-analytics: init({ host, site }) is required');
  loaded = true;
  queue();
  const s = document.createElement('script');
  s.defer = true;
  s.src = opts.host.replace(/\/+$/, '') + '/t.js';
  s.setAttribute('data-site', opts.site);
  if (opts.returning) s.setAttribute('data-returning', 'true');
  if (opts.auto === false) s.setAttribute('data-auto', 'false');
  else if (typeof opts.auto === 'string') s.setAttribute('data-auto', opts.auto);
  if (opts.hash) s.setAttribute('data-hash', 'true');
  if (opts.dev) s.setAttribute('data-dev', 'true');
  document.head.appendChild(s);
}

/** Send a custom event, e.g. track('convert_done', { tool: 'png-to-jpg' }). Queued until the script loads. */
export function track(name, props) {
  const t = queue();
  if (t) t(name, props);
}

/** Manually record a pageview (only needed for unusual routers; SPA navigation is tracked automatically). */
export function pageview() {
  if (typeof window === 'undefined') return;
  if (window.footfall && window.footfall.pageview) window.footfall.pageview();
}

/** Stop tracking this browser (e.g. your own visits). */
export function optOut() {
  try { localStorage.setItem('footfall_ignore', '1'); } catch {}
}
export function optIn() {
  try { localStorage.removeItem('footfall_ignore'); } catch {}
}

/**
 * Typed tracker: createTracker<{ convert_done: { tool: string } }>() gives autocomplete + type checks.
 */
export function createTracker() {
  return { track, pageview };
}
