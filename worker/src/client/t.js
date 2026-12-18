/*! Footfall tracker — cookieless web analytics. MIT. */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script || window.__footfall) return;
  window.__footfall = true;

  var site = script.getAttribute('data-site');
  var endpoint = (script.getAttribute('data-api') || new URL(script.src).origin) + '/api/event';
  var returning = script.getAttribute('data-returning') === 'true';
  var autoAttr = script.getAttribute('data-auto');
  var auto = autoAttr === 'false' ? '' : autoAttr || 'outbound,downloads,404,errors';
  var hashMode = script.getAttribute('data-hash') === 'true';
  var DL = /\.(pdf|zip|rar|7z|gz|tar|dmg|exe|msi|pkg|apk|ipa|deb|rpm|csv|xlsx?|docx?|pptx?|txt|epub|mp3|wav|flac|m4a|mp4|mov|avi|mkv|webm|png|jpe?g|gif|webp|svg|avif|heic|psd|ai|json|xml|iso|bin)(\?|#|$)/i;

  // ---------- opt-out ----------
  try {
    if (location.hash === '#footfall-ignore') localStorage.setItem('footfall_ignore', '1');
    if (location.hash === '#footfall-unignore') localStorage.removeItem('footfall_ignore');
  } catch (e) {}
  function disabled() {
    try { if (localStorage.getItem('footfall_ignore')) return true; } catch (e) {}
    return (
      navigator.webdriver ||
      window.__nightmare || window.callPhantom || window._phantom ||
      /^(localhost|127\.|0\.0\.0\.0|\[::1\]|.*\.local$)/.test(location.hostname) && script.getAttribute('data-dev') !== 'true' ||
      location.protocol === 'file:'
    );
  }

  function rid() {
    var a = new Uint8Array(9);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(36)).slice(-2); }).join('');
  }

  var uid = null;
  if (returning) {
    try { uid = localStorage.getItem('footfall_uid'); if (!uid) { uid = rid() + rid(); localStorage.setItem('footfall_uid', uid); } } catch (e) {}
  }

  function currentPath() {
    return hashMode ? location.pathname + location.hash.replace(/^#!?/, '').replace(/^(?!\/)/, '/') : location.pathname;
  }

  function send(payload, beacon) {
    if (disabled()) return;
    payload.s = site;
    var body = JSON.stringify(payload);
    if (beacon && navigator.sendBeacon && navigator.sendBeacon(endpoint, body)) return;
    try {
      fetch(endpoint, { method: 'POST', body: body, keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' } }).catch(function () {});
    } catch (e) {}
  }

  // ---------- engagement + vitals for the current page ----------
  var page = null; // { id, path, engaged, since, scroll, vitals }
  function now() { return Date.now(); }
  function engagedMs() {
    if (!page) return 0;
    return page.engaged + (page.since ? now() - page.since : 0);
  }
  function scrollPct() {
    var d = document.documentElement, b = document.body;
    var h = Math.max(d.scrollHeight, b ? b.scrollHeight : 0) - window.innerHeight;
    var y = window.scrollY || d.scrollTop || 0;
    return h <= 0 ? 100 : Math.min(100, Math.round((y / h) * 100));
  }
  function flush() {
    if (!page) return;
    var e = engagedMs();
    if (e < 300 && !page.vitalsDirty) return;
    send({ t: 'engage', i: page.id, e: e, sc: page.scroll, v: page.vitals }, true);
    page.vitalsDirty = false;
  }
  addEventListener('scroll', function () { if (page) page.scroll = Math.max(page.scroll, scrollPct()); }, { passive: true });
  document.addEventListener('visibilitychange', function () {
    if (!page) return;
    if (document.visibilityState === 'hidden') {
      if (page.since) { page.engaged += now() - page.since; page.since = 0; }
      flush();
    } else {
      page.since = now();
    }
  });
  addEventListener('pagehide', flush);

  // Core Web Vitals (initial page load only)
  var vitals = {};
  function vital(k, v) { vitals[k] = Math.round(v * (k === 'cls' ? 1000 : 1)) / (k === 'cls' ? 1000 : 1); if (page && page.first) { page.vitals = vitals; page.vitalsDirty = true; } }
  function observe(type, cb, opts) {
    try {
      var po = new PerformanceObserver(function (l) { cb(l.getEntries()); });
      po.observe(Object.assign({ type: type, buffered: true }, opts || {}));
    } catch (e) {}
  }
  try {
    var nav = performance.getEntriesByType('navigation')[0];
    if (nav && nav.responseStart > 0) vital('ttfb', nav.responseStart);
  } catch (e) {}
  observe('paint', function (es) { es.forEach(function (e) { if (e.name === 'first-contentful-paint') vital('fcp', e.startTime); }); });
  observe('largest-contentful-paint', function (es) { var e = es[es.length - 1]; if (e) vital('lcp', e.startTime); });
  var clsVal = 0, clsWin = 0, clsFirst = 0, clsLast = 0;
  observe('layout-shift', function (es) {
    es.forEach(function (e) {
      if (e.hadRecentInput) return;
      if (clsWin && e.startTime - clsLast < 1000 && e.startTime - clsFirst < 5000) { clsWin += e.value; } else { clsWin = e.value; clsFirst = e.startTime; }
      clsLast = e.startTime;
      if (clsWin > clsVal) { clsVal = clsWin; vital('cls', clsVal); }
    });
  });
  var inpMax = 0;
  observe('event', function (es) {
    es.forEach(function (e) { if (e.interactionId && e.duration > inpMax) { inpMax = e.duration; vital('inp', inpMax); } });
  }, { durationThreshold: 40 });

  // ---------- pageviews ----------
  var lastPath = null, firstView = true;
  function pageview(force) {
    var path = currentPath();
    if (!force && path === lastPath) return;
    if (page) { if (page.since) { page.engaged += now() - page.since; page.since = 0; } flush(); }
    lastPath = path;
    page = { id: rid(), path: path, engaged: 0, since: document.visibilityState === 'visible' ? now() : 0, scroll: 0, first: firstView, vitals: firstView ? vitals : null };
    if (firstView && Object.keys(vitals).length) page.vitalsDirty = true;
    var ref = '';
    try { if (firstView && document.referrer && new URL(document.referrer).host !== location.host) ref = document.referrer; } catch (e) {}
    send({ t: 'pageview', i: page.id, p: path, q: firstView ? location.search : '', r: ref, w: screen.width, l: navigator.language, u: uid });
    firstView = false;
    setTimeout(function () { if (page) page.scroll = Math.max(page.scroll, scrollPct()); check404(); }, 300);
  }

  function track(name, props) {
    if (!name) return;
    send({ t: 'event', n: String(name).slice(0, 64), d: props && typeof props === 'object' ? props : null, p: currentPath(), w: screen.width, l: navigator.language, u: uid });
  }

  // ---------- automatic events ----------
  function has(k) { return auto.indexOf(k) !== -1; }
  function check404() {
    if (!has('404')) return;
    if (document.querySelector('[data-footfall-404]') || document.querySelector('meta[name="footfall-404"]')) track('404', { path: currentPath() });
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    var tagged = t && t.closest && t.closest('[data-footfall]');
    if (tagged) {
      var props = {};
      Array.prototype.forEach.call(tagged.attributes, function (a) { if (a.name.indexOf('data-footfall-') === 0 && a.name !== 'data-footfall-404') props[a.name.slice(11)] = a.value; });
      track(tagged.getAttribute('data-footfall'), Object.keys(props).length ? props : null);
    }
    var a = t && t.closest && t.closest('a[href]');
    if (!a) return;
    var url;
    try { url = new URL(a.href, location.href); } catch (err) { return; }
    if (has('downloads') && (DL.test(url.pathname) || a.hasAttribute('download'))) {
      track('File Download', { url: url.host === location.host ? url.pathname : url.href.slice(0, 200) });
    } else if (has('outbound') && /^https?:$/.test(url.protocol) && url.host !== location.host) {
      track('Outbound Link', { url: (url.host + url.pathname).slice(0, 200) });
    }
  }, true);

  var errors = 0;
  function onError(msg, src) {
    if (!has('errors') || errors >= 5) return;
    errors++;
    track('JS Error', { message: String(msg || 'Unknown error').slice(0, 150), source: String(src || '').slice(0, 150), page: currentPath() });
  }
  addEventListener('error', function (e) {
    if (e.target && e.target !== window) return; // resource errors
    onError(e.message, (e.filename || '').replace(location.origin, '').split('?')[0] + ':' + (e.lineno || 0));
  });
  addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    onError('Unhandled rejection: ' + (r && r.message ? r.message : r), '');
  });

  // ---------- SPA navigation ----------
  function wrap(fn) {
    var orig = history[fn];
    history[fn] = function () { var r = orig.apply(this, arguments); setTimeout(function () { pageview(); }, 0); return r; };
  }
  wrap('pushState'); wrap('replaceState');
  addEventListener('popstate', function () { pageview(); });
  if (hashMode) addEventListener('hashchange', function () { pageview(); });

  // ---------- public API ----------
  var queue = (window.footfall && window.footfall.q) || [];
  window.footfall = function (name, props) { track(name, props); };
  window.footfall.pageview = function () { pageview(true); };
  window.footfall.track = track;

  function start() {
    pageview(true);
    queue.forEach(function (args) { window.footfall.apply(null, args); });
  }
  if (document.visibilityState === 'prerender') document.addEventListener('visibilitychange', start, { once: true });
  else start();
})();
