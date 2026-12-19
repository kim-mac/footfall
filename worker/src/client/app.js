/* Footfall dashboard */
import * as ui from './dashboard.jsx';
(function () {
  'use strict';
  var SHARE = window.FOOTFALL_SHARE || null;
  var $app = document.getElementById('app');

  // ---------------- utils ----------------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { n = Number(n) || 0; if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M'; if (Math.abs(n) >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k'; return n.toLocaleString(); }
  function dur(s) { s = Math.round(Number(s) || 0); if (s < 60) return s + 's'; var m = Math.floor(s / 60); if (m < 60) return m + 'm ' + (s % 60) + 's'; return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }
  function ms(v) { return v == null ? '–' : v >= 1000 ? (v / 1000).toFixed(2) + 's' : Math.round(v) + 'ms'; }
  function ago(ts) { var s = Math.round((Date.now() - ts) / 1000); return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : Math.floor(s / 3600) + 'h'; }
  function flag(cc) { return cc && /^[A-Z]{2}$/.test(cc) && cc !== 'XX' && cc !== 'T1' ? String.fromCodePoint.apply(null, cc.split('').map(function (c) { return 127397 + c.charCodeAt(0); })) : icon('globe'); }
  var regionNames; try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) {}
  function country(cc) { try { return regionNames && cc && cc.length === 2 ? regionNames.of(cc) : cc; } catch (e) { return cc; } }
  function srcIcon(name) {
    var symbol = name === 'Direct' ? icon('arrow') : icon('source:' + name) || icon('globe');
    return '<span class="favicon">' + symbol + '</span>';
  }
  function toast(msg) { var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2600); }
  function copy(text) { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast('Copied'); }, function () { prompt('Copy this:', text); }); }
  window.__footfallCopy = function (btn) { copy(btn.parentNode.getAttribute('data-copy')); };

  function icon(key) { return REPORT_ICONS[key]; }
  var DIM_LABELS = { source: 'Source', ref: 'Referrer', referrer: 'Referrer URL', utm_source: 'UTM source', medium: 'UTM medium', campaign: 'Campaign', content: 'UTM content', term: 'UTM term', country: 'Country', region: 'Region', city: 'City', device: 'Device', browser: 'Browser', os: 'OS', screen: 'Screen', lang: 'Language', entry: 'Entry page', exit: 'Exit page', page: 'Page', event: 'Event', returning: 'Visitor type' };
  var PERIODS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['24h', 'Last 24 hours'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['6mo', 'Last 6 months'], ['12mo', 'Last 12 months'], ['custom', 'Custom range…']];
  var TABS = [['overview', 'Overview'], ['realtime', 'Realtime'], ['goals', 'Goals & funnels'], ['journeys', 'Journeys'], ['performance', 'Performance'], ['crawlers', 'AI crawlers'], ['settings', 'Settings']];

  // ---------------- state ----------------
  var qs = new URLSearchParams(location.search);
  var S = {
    me: null, site: qs.get('site'), period: qs.get('period') || 'lastPeriod', from: qs.get('from') || '', to: qs.get('to') || '',
    compare: qs.get('compare') !== 'false', tab: qs.get('tab') || 'overview', metric: 'visitors',
    filters: [], ptab: {}, data: {}, timer: null,
  };
  qs.forEach(function (v, k) { if (k.indexOf('f_') === 0) S.filters.push({ dim: k.slice(2), value: v }); });
  try { if (S.period === 'lastPeriod') S.period = localStorage.getItem('footfall_period') || '7d'; } catch (e) { S.period = '7d'; }

  function syncUrl() {
    var p = new URLSearchParams();
    if (S.site) p.set('site', S.site);
    p.set('period', S.period);
    if (S.period === 'custom') { p.set('from', S.from); p.set('to', S.to); }
    if (!S.compare) p.set('compare', 'false');
    if (S.tab !== 'overview') p.set('tab', S.tab);
    S.filters.forEach(function (f) { p.append('f_' + f.dim, f.value); });
    history.replaceState(null, '', location.pathname + '?' + p.toString());
  }

  function query(extra) {
    var p = new URLSearchParams();
    p.set('site', S.site);
    p.set('period', S.period);
    if (S.period === 'custom') { p.set('from', S.from); p.set('to', S.to); }
    S.filters.forEach(function (f) { p.append('f_' + f.dim, f.value); });
    if (SHARE) p.set('share', SHARE);
    Object.keys(extra || {}).forEach(function (k) { if (extra[k] !== undefined && extra[k] !== null) p.set(k, extra[k]); });
    return p.toString();
  }

  function api(path, opts) {
    opts = opts || {};
    var url = path + (SHARE && path.indexOf('share=') === -1 ? (path.indexOf('?') === -1 ? '?' : '&') + 'share=' + SHARE : '');
    return fetch(url, { method: opts.method || 'GET', headers: opts.body ? { 'Content-Type': 'application/json' } : {}, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 401 && !SHARE) { showLogin(); throw new Error('auth'); }
        return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Request failed'); return j; });
      });
  }
  function stats(name, extra) { return api('/api/stats/' + name + '?' + query(extra)); }

  // ---------------- login ----------------
  function showLogin(msg) {
    clearInterval(S.timer);
    window.onresize = null;
    ++renderSeq;
    ui.closeModal();
    ui.dispose($app);
    ui.login($app, msg);
    document.getElementById('lf').onsubmit = function (e) {
      e.preventDefault();
      var b = e.target.querySelector('button'); b.disabled = true;
      fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('pw').value }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error); }); })
        .then(boot, function (err) { b.disabled = false; document.getElementById('le').textContent = err.message || 'Sign-in failed'; });
    };
  }

  // ---------------- shell ----------------
  function boot() {
    api('/api/me').then(function (me) {
      S.me = me;
      if (!me.sites.length && me.role === 'admin') { S.tab = 'settings'; }
      if (!me.sites.some(function (s) { return s.id === S.site; })) { try { S.site = localStorage.getItem('footfall_site'); } catch (e) {} }
      if (!me.sites.some(function (s) { return s.id === S.site; })) S.site = me.sites[0] ? me.sites[0].id : null;
      shell();
    }).catch(function (e) { if (e.message !== 'auth') { ui.dispose($app); $app.innerHTML = '<div class="wrap"><div class="empty">' + esc(e.message) + '</div></div>'; } });
  }

  function isAdmin() { return S.me && S.me.role === 'admin'; }

  function shell() {
    var tabs = TABS.filter(function (t) { return t[0] !== 'settings' || isAdmin(); });
    ui.dispose($app);
    ui.shell($app, S, tabs, PERIODS, isAdmin(), SHARE, function (checked) {
      S.compare = checked;
      render();
    });

    var el = function (id) { return document.getElementById(id); };
    var layout = $app.firstElementChild, mobile = matchMedia('(max-width: 800px)');
    function navigation(open) {
      var drawer = mobile.matches && open;
      layout.classList.toggle('open', drawer);
      el('sidebar').inert = mobile.matches && !drawer;
      layout.querySelector('main').inert = drawer;
      el('menu').setAttribute('aria-expanded', String(drawer));
      var compact = layout.classList.contains('compact');
      el('collapse').title = mobile.matches ? 'Close navigation' : compact ? 'Expand sidebar' : 'Collapse sidebar';
      el('collapse').setAttribute('aria-label', el('collapse').title);
      el('collapse').setAttribute('aria-expanded', String(mobile.matches ? drawer : !compact));
    }
    function closeDrawer() {
      if (!layout.classList.contains('open')) return;
      navigation(false);
      el('menu').focus();
    }
    navigation(false);
    el('menu').onclick = function () { navigation(true); el('collapse').focus(); };
    el('shade').onclick = closeDrawer;
    layout.onkeydown = function (e) { if (e.key === 'Escape') closeDrawer(); };
    el('collapse').onclick = function () {
      if (mobile.matches) return closeDrawer();
      layout.classList.toggle('compact');
      navigation(false);
      resizeCharts();
    };
    window.onresize = function () {
      if (!layout.isConnected) return;
      navigation(layout.classList.contains('open'));
      resizeCharts();
    };
    if (el('site')) el('site').onchange = function (e) { S.site = e.target.value; closeDrawer(); try { localStorage.setItem('footfall_site', S.site); } catch (x) {} S.filters = []; render(); };
    el('period').onchange = function (e) {
      S.period = e.target.value;
      el('custom').classList.toggle('hidden', S.period !== 'custom');
      if (S.period === 'custom') {
        if (!S.from) { var d = new Date(); S.to = d.toISOString().slice(0, 10); d.setDate(d.getDate() - 13); S.from = d.toISOString().slice(0, 10); el('from').value = S.from; el('to').value = S.to; }
      } else { try { localStorage.setItem('footfall_period', S.period); } catch (x) {} }
      render();
    };
    el('from').onchange = function (e) { S.from = e.target.value; render(); };
    el('to').onchange = function (e) { S.to = e.target.value; render(); };
    el('live').onclick = function () { S.tab = 'realtime'; markTab(); render(); };
    if (el('export')) el('export').onchange = function (e) { if (e.target.value) { location.href = '/api/stats/export?' + query({ kind: e.target.value }); e.target.value = ''; } };
    if (el('logout')) el('logout').onclick = function () { api('/api/logout', { method: 'POST' }).then(function () { showLogin(); }); };
    el('tabs').onclick = function (e) {
      var button = e.target.closest('[data-tab]');
      if (!button) return;
      closeDrawer();
      S.tab = button.dataset.tab;
      markTab();
      render();
      window.scrollTo(0, 0);
    };
    markTab();
    render();
  }

  function markTab() {
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      var selected = b.dataset.tab === S.tab;
      b.classList.toggle('on', selected);
      if (selected) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    var active = document.querySelector('#tabs .on');
    document.getElementById('viewTitle').textContent = active ? active.textContent : 'Overview';
  }

  function renderFilters() {
    var box = document.getElementById('filters');
    if (!box) return;
    var hide = S.tab === 'settings' || S.tab === 'realtime' || S.tab === 'crawlers';
    box.innerHTML = hide ? '' : S.filters.map(function (f, i) {
      var v = f.value.charAt(0) === '!' ? 'is not ' + f.value.slice(1) : f.value;
      if (f.dim === 'country') v = (f.value.charAt(0) === '!' ? 'is not ' : '') + country(f.value.replace('!', ''));
      return '<span class="chip">' + esc(DIM_LABELS[f.dim] || f.dim) + ' <b>' + esc(v) + '</b><button data-i="' + i + '" aria-label="Remove filter">' + icon('close') + '</button></span>';
    }).join('') + (S.filters.length > 1 ? '<button class="btn sm" id="clearf">Clear all</button>' : '');
    box.onclick = function (e) {
      var i = e.target.closest('button')?.getAttribute('data-i') ?? null;
      if (i !== null) { S.filters.splice(+i, 1); render(); }
      if (e.target.id === 'clearf') { S.filters = []; render(); }
    };
  }

  function addFilter(dim, value) {
    if (value == null || value === '') return;
    S.filters = S.filters.filter(function (f) { return f.dim !== dim; });
    S.filters.push({ dim: dim, value: String(value) });
    if (S.tab !== 'overview' && S.tab !== 'goals' && S.tab !== 'journeys' && S.tab !== 'performance') S.tab = 'overview';
    markTab();
    render();
  }

  var renderSeq = 0;
  function render() {
    syncUrl();
    renderFilters();
    clearInterval(S.timer);
    var view = document.getElementById('view');
    ui.dispose(view);
    if (!S.site && S.tab !== 'settings') { view.innerHTML = '<div class="card panel"><div class="empty">No sites yet.' + (isAdmin() ? ' Add your first site in Settings.' : '') + '</div></div>'; return; }
    var seq = ++renderSeq;
    var fn = { overview: overview, realtime: realtimeView, goals: goalsView, journeys: journeysView, performance: perfView, crawlers: crawlersView, settings: settingsView }[S.tab] || overview;
    fn(view, function () { return seq === renderSeq; });
    refreshLive();
    S.timer = setInterval(function () {
      refreshLive();
      if (S.tab === 'realtime') realtimeView(view, function () { return true; }, true);
      else if (S.tab === 'overview' && /today|24h/.test(S.period) && !document.hidden) overview(view, function () { return seq === renderSeq; }, true);
    }, S.tab === 'realtime' ? 10000 : 60000);
  }

  function refreshLive() {
    if (!S.site) return;
    stats('realtime').then(function (r) { var n = document.getElementById('liveN'); if (n) n.textContent = fmt(r.active); }).catch(function () {});
  }

  // ---------------- charts ----------------
  // Horizontal control handles keep each segment within the sampled range.
  function curve(values, x, y) {
    return values.map(function (value, i) {
      var end = x(i).toFixed(1) + ',' + y(value).toFixed(1);
      if (!i) return 'M' + end;
      var dx = (x(i) - x(i - 1)) * .34;
      return 'C' + (x(i - 1) + dx).toFixed(1) + ',' + y(values[i - 1]).toFixed(1) +
        ' ' + (x(i) - dx).toFixed(1) + ',' + y(value).toFixed(1) + ' ' + end;
    }).join('');
  }

  function lineChart(svgHost, tipHost, series, prev, key, format, bucket) {
    var W = svgHost.clientWidth || 900, H = 240, L = 44, R = 10, T = 10, B = 26;
    var vals = series.map(function (d) { return d[key] || 0; });
    var pvals = prev ? prev.map(function (d) { return d[key] || 0; }) : [];
    var max = Math.max.apply(null, vals.concat(pvals).concat([1]));
    var nice = Math.pow(10, Math.floor(Math.log10(max))); max = Math.ceil(max / nice) * nice || 1;
    var n = Math.max(series.length - 1, 1);
    var x = function (i) { return L + (i / n) * (W - L - R); };
    var y = function (v) { return T + (1 - v / max) * (H - T - B); };
    var out = '';
    for (var g = 0; g <= 4; g++) {
      var gv = (max / 4) * g, gy = y(gv);
      out += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" stroke="var(--line)" stroke-dasharray="4 5" stroke-width="1"/>';
      out += '<text x="' + (L - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="11" fill="var(--faint)">' + esc(format(gv, true)) + '</text>';
    }
    var path = function (arr) { return curve(arr, x, y); };
    if (prev && pvals.length) out += '<path d="' + path(pvals.slice(0, series.length)) + '" fill="none" stroke="#a1b3c8" stroke-width="1.5" stroke-dasharray="4 4"/>';
    if (vals.length) {
      out += '<defs><linearGradient id="skyArea" x2="0" y2="1"><stop stop-color="#89ceff" stop-opacity=".48"/><stop offset="1" stop-color="#89ceff" stop-opacity=".04"/></linearGradient></defs>';
      out += '<path d="' + path(vals) + 'L' + x(vals.length - 1) + ',' + y(0) + 'L' + x(0) + ',' + y(0) + 'Z" fill="url(#skyArea)"/>';
      out += '<path d="' + path(vals) + '" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round"/>';
    }
    var step = Math.ceil(series.length / Math.max(2, Math.floor(W / 90)));
    series.forEach(function (d, i) {
      if (i % step) return;
      out += '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="11" fill="var(--faint)">' + esc(label(d.t, bucket)) + '</text>';
    });
    out += '<line id="xh" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--faint)" stroke-width="1" visibility="hidden"/><circle id="xd" r="4" fill="var(--accent)" visibility="hidden"/>';
    svgHost.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svgHost.innerHTML = out;
    var xh = svgHost.querySelector('#xh'), xd = svgHost.querySelector('#xd');
    svgHost.onmousemove = function (e) {
      var r = svgHost.getBoundingClientRect();
      var px = (e.clientX - r.left) * (W / r.width);
      var i = Math.round(((px - L) / (W - L - R)) * n);
      if (i < 0 || i >= series.length) return;
      xh.setAttribute('x1', x(i)); xh.setAttribute('x2', x(i)); xh.setAttribute('visibility', 'visible');
      xd.setAttribute('cx', x(i)); xd.setAttribute('cy', y(vals[i])); xd.setAttribute('visibility', 'visible');
      tipHost.innerHTML = '<b>' + esc(label(series[i].t, bucket, true)) + '</b><br>' + esc(format(vals[i])) + (prev && prev[i] ? '<br><span style="opacity:.7">Previous: ' + esc(format(pvals[i])) + '</span>' : '');
      tipHost.style.display = 'block';
      var left = (x(i) / W) * r.width + 16;
      left = Math.max(8, Math.min(left, r.width - tipHost.offsetWidth + 8));
      tipHost.style.left = left + 'px'; tipHost.style.top = '44px';
    };
    svgHost.onmouseleave = function () { tipHost.style.display = 'none'; xh.setAttribute('visibility', 'hidden'); xd.setAttribute('visibility', 'hidden'); };
  }

  function barChart(host, data, keys, colors, labels, bucket) {
    var W = host.clientWidth || 900, H = 180, B = 22, T = 6;
    var max = Math.max.apply(null, data.map(function (d) { return keys.reduce(function (a, k) { return a + (d[k] || 0); }, 0); }).concat([1]));
    var bw = W / Math.max(data.length, 1), gap = Math.min(4, bw * 0.2), out = '';
    data.forEach(function (d, i) {
      var y0 = H - B;
      keys.forEach(function (k, j) {
        var h = ((d[k] || 0) / max) * (H - B - T);
        if (h > 0) out += '<rect x="' + (i * bw + gap / 2) + '" y="' + (y0 - h) + '" width="' + Math.max(1, bw - gap) + '" height="' + h + '" rx="2" fill="' + colors[j] + '"><title>' + esc(labels ? labels(d) : '') + '</title></rect>';
        y0 -= h;
      });
    });
    var step = Math.ceil(data.length / Math.max(2, Math.floor(W / 80)));
    data.forEach(function (d, i) { if (i % step === 0 && d.t) out += '<text x="' + (i * bw + bw / 2) + '" y="' + (H - 5) + '" text-anchor="middle" font-size="11" fill="var(--faint)">' + esc(label(d.t, bucket)) + '</text>'; });
    host.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    host.style.height = H + 'px';
    host.innerHTML = out;
    host.redraw = function () { barChart(host, data, keys, colors, labels, bucket); };
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function label(t, bucket, long) {
    if (!t) return '';
    if (bucket === 'hour') { var h = +t.slice(11, 13); var hl = (h % 12 || 12) + (h < 12 ? 'am' : 'pm'); return long ? MONTHS[+t.slice(5, 7) - 1] + ' ' + +t.slice(8, 10) + ', ' + hl : hl; }
    if (bucket === 'month') return MONTHS[+t.slice(5, 7) - 1] + (long ? ' ' + t.slice(0, 4) : '');
    return MONTHS[+t.slice(5, 7) - 1] + ' ' + +t.slice(8, 10);
  }

  // ---------------- lists ----------------
  function listRows(rows, opts) {
    // opts: { key, metric, metric2, fmt, fmt2, dim, icon, label }
    if (!rows || !rows.length) return '<div class="empty">' + (opts.empty || 'No data for this period') + '</div>';
    var max = Math.max.apply(null, rows.map(function (r) { return r[opts.metric] || 0; }).concat([1]));
    return '<div class="cols"><span>' + esc(opts.title || '') + '</span>' + (opts.metric2 ? '<span>' + esc(opts.h2) + '</span>' : '') + '<span>' + esc(opts.h1) + '</span></div>' +
      rows.map(function (r) {
        var name = r[opts.key || 'name'];
        var shown = opts.label ? opts.label(r) : esc(name == null ? '(none)' : name);
        return '<div class="r' + (opts.dim ? '' : ' static') + '" data-dim="' + esc(opts.dim || '') + '" data-v="' + esc(opts.value ? opts.value(r) : name) + '" title="' + esc(name) + '">' +
          '<div class="bar" style="width:' + (((r[opts.metric] || 0) / max) * 100).toFixed(1) + '%"></div>' +
          '<span class="n">' + shown + '</span>' +
          (opts.metric2 ? '<span class="m sub">' + (opts.fmt2 || fmt)(r[opts.metric2]) + '</span>' : '') +
          '<span class="m">' + (opts.fmt || fmt)(r[opts.metric]) + '</span></div>';
      }).join('');
  }

  function bindRows(host) {
    host.addEventListener('click', function (e) {
      var r = e.target.closest('.r');
      if (!r || r.classList.contains('static')) return;
      var dim = r.getAttribute('data-dim');
      if (dim === '__event') { openProps(r.getAttribute('data-v')); return; }
      if (dim) { ui.closeModal(); addFilter(dim, r.getAttribute('data-v')); }
    });
  }

  // label renderers per dimension
  function dimLabel(dim) {
    if (dim === 'source') return function (r) { return srcIcon(r.name) + ' ' + esc(r.name); };
    if (dim === 'ref') return function (r) { return srcIcon(r.name) + ' ' + esc(r.name); };
    if (dim === 'country') return function (r) { return flag(r.name) + ' ' + esc(country(r.name)); };
    return null;
  }

  // ---------------- panels (overview) ----------------
  var PANELS = [
    { id: 'src', tabs: [['source', 'Sources'], ['ref', 'Referrers'], ['campaign', 'Campaigns'], ['medium', 'UTM medium']], h1: 'Visitors' },
    { id: 'pages', tabs: [['page', 'Top pages'], ['entry', 'Entry pages'], ['exit', 'Exit pages']], h1: 'Visitors' },
    { id: 'loc', tabs: [['country', 'Countries'], ['region', 'Regions'], ['city', 'Cities']], h1: 'Visitors' },
    { id: 'tech', tabs: [['device', 'Devices'], ['browser', 'Browsers'], ['os', 'OS'], ['screen', 'Screen'], ['lang', 'Language']], h1: 'Visitors' },
  ];

  function panelHtml(p) {
    var cur = S.ptab[p.id] || p.tabs[0][0];
    return '<div class="card panel" id="p-' + p.id + '"><div class="panel-head"><div class="ptabs">' +
      p.tabs.map(function (t) { return '<a data-p="' + p.id + '" data-t="' + t[0] + '" class="' + (t[0] === cur ? 'on' : '') + '">' + t[1] + '</a>'; }).join('') +
      '</div></div><div class="pbody"><div class="empty loading" role="status">Loading…</div></div><div class="more"><a data-more="' + p.id + '">Details</a></div></div>';
  }

  function loadPanel(p, isCurrent) {
    var dim = S.ptab[p.id] || p.tabs[0][0];
    var body = document.querySelector('#p-' + p.id + ' .pbody');
    if (!body) return;
    stats('breakdown', { dim: dim, limit: 9 }).then(function (r) {
      if (!isCurrent()) return;
      var isPage = dim === 'page';
      body.innerHTML = listRows(r.results, { dim: dim, metric: 'visitors', h1: 'Visitors', metric2: isPage ? 'pageviews' : null, h2: 'Views', label: dimLabel(dim) });
    }).catch(function (e) { body.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }

  function overview(view, isCurrent, silent) {
    if (!silent) {
      view.innerHTML =
        '<div class="kpis" id="kpis"></div>' +
        '<div class="card chart-card"><div class="chart-head"><span id="chartTitle"></span><div class="legend"><span><i></i>This period</span>' + (S.compare ? '<span><i class="prev"></i>Previous</span>' : '') + '</div></div><svg class="chart" id="chart"></svg><div class="tip" id="tip"></div></div>' +
        '<div class="grid">' + PANELS.map(panelHtml).join('') +
        '<div class="card panel" id="p-events"><div class="panel-head"><div class="ptabs"><a class="on">Custom events</a></div></div><div class="pbody"><div class="empty loading" role="status">Loading…</div></div></div>' +
        '<div class="card panel" id="p-goals"><div class="panel-head"><div class="ptabs"><a class="on" id="goalsTab">Goal conversions</a></div></div><div class="pbody"><div class="empty loading" role="status">Loading…</div></div></div>' +
        '</div>' +
        '<div class="card panel" id="p-tools" style="margin-top:12px"><div class="panel-head"><div class="ptabs"><a data-tb="page" class="' + (S.toolsBy === 'tool' ? '' : 'on') + '">Tool usage by page</a><a data-tb="tool" class="' + (S.toolsBy === 'tool' ? 'on' : '') + '">By tool</a></div><span class="note">Used = did something on the page (converted, downloaded, any custom event)</span></div><div class="pbody"><div class="empty loading" role="status">Loading…</div></div></div>' +
        '<div class="card panel" id="p-ret" style="margin-top:12px"><div class="panel-head"><b>New vs returning visitors</b><span class="note" id="retNote"></span></div><div class="pbody"><div class="empty loading" role="status">Loading…</div></div></div>';
      view.querySelector('.grid').addEventListener('click', function (e) {
        var t = e.target;
        if (t.getAttribute('data-p')) { S.ptab[t.getAttribute('data-p')] = t.getAttribute('data-t'); Array.prototype.forEach.call(t.parentNode.children, function (a) { a.classList.toggle('on', a === t); }); loadPanel(PANELS.filter(function (p) { return p.id === t.getAttribute('data-p'); })[0], isCurrent); }
        if (t.getAttribute('data-more')) { var pid = t.getAttribute('data-more'); var pp = PANELS.filter(function (p) { return p.id === pid; })[0]; openDetails(S.ptab[pid] || pp.tabs[0][0]); }
      });
      bindRows(view.querySelector('.grid'));
      bindRows(document.getElementById('p-tools'));
      document.querySelector('#p-tools .ptabs').onclick = function (e) {
        var by = e.target.getAttribute('data-tb'); if (!by) return;
        S.toolsBy = by;
        Array.prototype.forEach.call(e.currentTarget.children, function (a) { a.classList.toggle('on', a === e.target); });
        loadTools(isCurrent);
      };
    }
    loadTools(isCurrent);
    loadReturning(isCurrent);
    stats('overview', { compare: S.compare ? 'true' : 'false' }).then(function (d) {
      if (!isCurrent()) return;
      S.data.overview = d;
      drawKpis(d);
      drawMain();
    }).catch(function (e) {
      if (!isCurrent() || e.message === 'auth') return;
      var box = document.getElementById('kpis');
      ui.dispose(box);
      box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>';
    });
    PANELS.forEach(function (p) { loadPanel(p, isCurrent); });
    stats('events').then(function (r) {
      if (!isCurrent()) return;
      var rows = r.results.filter(function (x) { return x.name !== 'JS Error'; });
      document.querySelector('#p-events .pbody').innerHTML = listRows(rows, { dim: '__event', metric: 'visitors', h1: 'Visitors', metric2: 'count', h2: 'Events', label: function (x) { return esc(x.name) + ' <span class="muted">· ' + x.conversion_rate + '%</span>'; } });
    });
    stats('goals').then(function (r) {
      if (!isCurrent()) return;
      var body = document.querySelector('#p-goals .pbody');
      if (!r.goals.length) { body.innerHTML = '<div class="empty">No goals yet.' + (isAdmin() ? ' <a href="#" id="mkgoal">Add a goal</a>' : '') + '</div>'; var mk = document.getElementById('mkgoal'); if (mk) mk.onclick = function (e) { e.preventDefault(); S.tab = 'goals'; markTab(); render(); }; return; }
      body.innerHTML = listRows(r.goals, { metric: 'visitors', h1: 'Uniques', metric2: 'conversion_rate', h2: 'CR', fmt2: function (v) { return v + '%'; }, label: function (g) { return esc(g.name); } });
    });
  }

  function loadTools(isCurrent) {
    var body = document.querySelector('#p-tools .pbody'); if (!body) return;
    var by = S.toolsBy === 'tool' ? 'tool' : 'page';
    stats('tools', { by: by, limit: 15 }).then(function (r) {
      if (!isCurrent()) return;
      var rows = r.results;
      if (!rows.length) {
        body.innerHTML = '<div class="empty">' + (by === 'tool' ? 'No events with a <code>tool</code> property yet. Send them like <code>footfall(\'convert_done\', { tool: \'png-to-jpg\' })</code>' : 'No data for this period') + '</div>';
        return;
      }
      if (by === 'tool') {
        var mx = Math.max.apply(null, rows.map(function (x) { return x.users; }).concat([1]));
        body.innerHTML = '<table class="t"><tr><th>Tool</th><th class="r-al">People who used it</th><th class="r-al">Times used</th><th class="r-al">Uses per person</th><th class="r-al">Pages</th></tr>' +
          rows.map(function (x) { return '<tr><td><div class="row-flex" style="flex-wrap:nowrap"><span style="display:inline-block;height:6px;border-radius:3px;background:var(--accent);width:' + Math.max(4, Math.round((x.users / mx) * 60)) + 'px"></span>' + esc(x.name) + '</div></td><td class="r-al"><b>' + fmt(x.users) + '</b></td><td class="r-al">' + fmt(x.uses) + '</td><td class="r-al">' + x.uses_per_user + '</td><td class="r-al">' + x.pages + '</td></tr>'; }).join('') + '</table>';
        return;
      }
      body.innerHTML = '<table class="t"><tr><th>Page</th><th class="r-al">Visitors</th><th class="r-al">Used it</th><th class="r-al">Usage rate</th><th class="r-al">Times used</th><th class="r-al">Avg time</th><th class="r-al">Total time</th></tr>' +
        rows.map(function (x) {
          var cr = x.conversion_rate;
          return '<tr class="r" data-dim="page" data-v="' + esc(x.name) + '" style="display:table-row"><td>' + esc(x.name) + '</td><td class="r-al">' + fmt(x.visitors) + '</td><td class="r-al"><b>' + fmt(x.users) + '</b></td>' +
            '<td class="r-al"><span class="row-flex" style="justify-content:flex-end;flex-wrap:nowrap"><span style="width:48px;height:6px;border-radius:3px;background:var(--line);overflow:hidden;display:inline-block"><span style="display:block;height:6px;width:' + Math.min(100, cr) + '%;background:var(--accent)"></span></span>' + cr + '%</span></td>' +
            '<td class="r-al">' + fmt(x.uses) + '</td><td class="r-al">' + dur(x.avg_time) + '</td><td class="r-al">' + dur(x.total_time) + '</td></tr>';
        }).join('') + '</table>';
    }).catch(function (e) { body.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }

  function loadReturning(isCurrent) {
    var body = document.querySelector('#p-ret .pbody'); if (!body) return;
    stats('retention').then(function (r) {
      if (!isCurrent()) return;
      if (!r.tracked_visits) {
        body.innerHTML = '<div class="empty">' + (r.enabled ? 'Returning-visitor tracking is on. Data appears as people visit with the updated snippet (<code>data-returning="true"</code>).'
          : 'Returning visitors are off for this site. ' + (isAdmin() ? '<a href="#" id="goRet">Turn it on in Settings</a> and add <code>data-returning="true"</code> to the script tag.' : '')) + '</div>';
        var g = document.getElementById('goRet'); if (g) g.onclick = function (e) { e.preventDefault(); S.tab = 'settings'; markTab(); render(); };
        return;
      }
      document.getElementById('retNote').textContent = r.enabled ? '' : 'Tracking is off now; showing earlier data';
      var tot = r.new.visitors + r.returning.visitors;
      body.innerHTML =
        '<div class="stat-row" style="margin-bottom:8px">' +
        '<div class="stat" style="padding:6px 8px"><div class="l">Returning visits</div><div class="v">' + r.returning_visit_share + '%</div><div class="s">of all visits</div></div>' +
        '<div class="stat" style="padding:6px 8px"><div class="l">Returning visitors</div><div class="v">' + fmt(r.returning.visitors) + '</div><div class="s">' + (tot ? Math.round((r.returning.visitors / tot) * 100) : 0) + '% of visitors</div></div>' +
        '<div class="stat" style="padding:6px 8px"><div class="l">New visitors</div><div class="v">' + fmt(r.new.visitors) + '</div><div class="s">first visit in this browser</div></div>' +
        '<div class="stat" style="padding:6px 8px"><div class="l">Visit duration</div><div class="v" style="font-size:18px;padding-top:6px">' + dur(r.returning.avg_duration) + ' <span class="muted" style="font-weight:500">vs ' + dur(r.new.avg_duration) + '</span></div><div class="s">returning vs new</div></div>' +
        '<div class="stat" style="padding:6px 8px"><div class="l">Pages per visit</div><div class="v" style="font-size:18px;padding-top:6px">' + r.returning.views_per_visit + ' <span class="muted" style="font-weight:500">vs ' + r.new.views_per_visit + '</span></div><div class="s">returning vs new</div></div>' +
        '</div><div class="grid">' +
        '<div><div class="section-title" style="margin:4px 0 6px;font-size:13px">Came back after</div>' + listRows(r.came_back_after, { metric: 'visits', h1: 'Visits' }) + '</div>' +
        '<div><div class="section-title" style="margin:4px 0 6px;font-size:13px">Visits per visitor</div>' + listRows(r.visits_per_visitor.map(function (x) { return { name: x.name + (x.name === '1' ? ' visit' : ' visits'), visitors: x.visitors }; }), { metric: 'visitors', h1: 'Visitors' }) + '</div>' +
        '</div>';
    }).catch(function (e) { body.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }

  var METRICS = [
    ['visitors', 'Unique visitors', fmt], ['visits', 'Total visits', fmt], ['pageviews', 'Pageviews', fmt],
    ['views_per_visit', 'Views per visit', function (v) { return (Math.round(v * 100) / 100).toString(); }],
    ['bounce_rate', 'Bounce rate', function (v) { return Math.round(v) + '%'; }, true], ['avg_duration', 'Visit duration', function (v) { return dur(v); }],
    ['events', 'Events', fmt],
  ];

  function metricSeries(series) {
    return (series || []).map(function (p) {
      return Object.assign({}, p, { views_per_visit: p.visits ? p.pageviews / p.visits : 0 });
    });
  }

  function sparkline(series, key) {
    if (key === 'events') return '';
    if (series.length < 2) return '';
    var values = series.map(function (point) { return point[key] || 0; });
    var low = Math.min.apply(null, values), range = Math.max.apply(null, values) - low;
    var path = curve(values, function (i) { return 80 * i / (values.length - 1); },
      function (v) { return range ? 25 - 22 * (v - low) / range : 14; });
    return path;
  }

  function drawKpis(d) {
    var box = document.getElementById('kpis');
    var points = metricSeries(d.series);
    var rows = METRICS.map(function (m) {
      var c = d.change ? d.change[m[0]] : undefined;
      var cls = c == null ? 'flat' : (m[3] ? -c : c) > 0 ? 'up' : (m[3] ? -c : c) < 0 ? 'down' : 'flat';
      return { key: m[0], label: m[1], value: m[2](d.kpis[m[0]]),
        path: sparkline(points, m[0]), trend: cls, change: S.compare ? c : null,
        missing: S.compare && d.previous && c == null };
    });
    ui.metrics(box, rows, S.metric, function (m) {
      if (m === 'events') { var ev = document.getElementById('p-events'); if (ev) ev.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      S.metric = m;
      drawKpis(d);
      drawMain();
    });
  }

  function drawMain() {
    var d = S.data.overview; if (!d) return;
    var m = METRICS.filter(function (x) { return x[0] === S.metric; })[0] || METRICS[0];
    document.getElementById('chartTitle').textContent = m[1];
    lineChart(document.getElementById('chart'), document.getElementById('tip'), metricSeries(d.series), S.compare ? metricSeries(d.previous_series) : null, m[0], m[2], d.period.bucket);
  }

  // ---------------- modal ----------------

  function openDetails(dim) {
    var body = ui.modal(DIM_LABELS[dim] || dim, false);
    bindRows(body);
    var t;
    function load() {
      stats('breakdown', { dim: dim, limit: 100, search: body.querySelector('#ds').value || undefined }).then(function (r) {
        var rows = r.results;
        var isPage = dim === 'page';
        var cols = isPage ? [['visitors', 'Visitors', fmt], ['pageviews', 'Views', fmt], ['avg_time', 'Time on page', dur], ['avg_scroll', 'Scroll', function (v) { return v + '%'; }]]
          : [['visitors', 'Visitors', fmt], ['visits', 'Visits', fmt], ['bounce_rate', 'Bounce', function (v) { return v + '%'; }], ['avg_duration', 'Duration', dur]];
        var lab = dimLabel(dim);
        body.querySelector('#dt').innerHTML = rows.length ? '<table class="t"><tr><th>' + esc(DIM_LABELS[dim] || dim) + '</th>' + cols.map(function (c) { return '<th class="r-al">' + c[1] + '</th>'; }).join('') + '</tr>' +
          rows.map(function (x) { return '<tr class="r" data-dim="' + esc(dim) + '" data-v="' + esc(x.name) + '" style="display:table-row"><td>' + (lab ? lab(x) : esc(x.name)) + '</td>' + cols.map(function (c) { return '<td class="r-al">' + c[2](x[c[0]]) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>'
          : '<div class="empty">No results</div>';
      });
    }
    body.querySelector('#ds').oninput = function () { clearTimeout(t); t = setTimeout(load, 250); };
    load();
  }

  function openProps(name) {
    var body = ui.modal('Event: ' + name, true);
    bindRows(body);
    body.querySelector('#fe').onclick = function () { ui.closeModal(); addFilter('event', name); };
    stats('props', { name: name }).then(function (r) {
      if (!r.results.length) { body.querySelector('#pt').innerHTML = '<div class="empty">This event has no properties</div>'; return; }
      var groups = {};
      r.results.forEach(function (x) { (groups[x.prop] = groups[x.prop] || []).push(x); });
      body.querySelector('#pt').innerHTML = Object.keys(groups).map(function (k) {
        return '<div class="section-title" style="font-size:13px">' + esc(k) + '</div>' + listRows(groups[k].slice(0, 25), { key: 'value', metric: 'count', h1: 'Events', metric2: 'visitors', h2: 'Visitors' });
      }).join('');
    });
  }

  // ---------------- realtime ----------------
  function realtimeView(view, isCurrent, silent) {
    if (!silent) view.innerHTML = '<div class="stat-row"><div class="card stat"><div class="l">Visitors right now</div><div class="v" id="rtN">–</div><div class="s">active in the last 5 minutes</div></div></div>' +
      '<div class="card chart-card"><div class="chart-head"><span>Pageviews per minute, last 30 minutes</span></div><svg class="chart" id="rtc" style="height:180px"></svg></div>' +
      '<div class="grid three"><div class="card panel"><div class="panel-head"><b>Pages</b></div><div id="rtP"></div></div><div class="card panel"><div class="panel-head"><b>Sources</b></div><div id="rtS"></div></div><div class="card panel"><div class="panel-head"><b>Countries</b></div><div id="rtC"></div></div></div>' +
      '<div class="card panel" style="margin-top:12px"><div class="panel-head"><b>Live activity</b><span class="muted">last 30 minutes</span></div><div class="feed" id="rtF"></div></div>';
    stats('realtime').then(function (r) {
      if (!isCurrent() || !document.getElementById('rtN')) return;
      document.getElementById('rtN').textContent = fmt(r.active);
      var ln = document.getElementById('liveN'); if (ln) ln.textContent = fmt(r.active);
      barChart(document.getElementById('rtc'), r.minutes.map(function (m) { return { t: '', pageviews: m.pageviews, ago: m.ago }; }), ['pageviews'], ['var(--accent)'], function (d) { return d.pageviews + ' pageviews · ' + d.ago + ' min ago'; });
      document.getElementById('rtP').innerHTML = listRows(r.pages, { empty: 'Nobody on the site right now', metric: 'visitors', h1: 'Visitors' });
      document.getElementById('rtS').innerHTML = listRows(r.sources, { empty: 'Nobody on the site right now', metric: 'visitors', h1: 'Visitors', label: dimLabel('source') });
      document.getElementById('rtC').innerHTML = listRows(r.countries, { empty: 'Nobody on the site right now', metric: 'visitors', h1: 'Visitors', label: dimLabel('country') });
      document.getElementById('rtF').innerHTML = r.feed.length ? r.feed.map(function (e) {
        var what = e.type === 'pageview' ? 'viewed <b>' + esc(e.path) + '</b>' : 'triggered <b>' + esc(e.name) + '</b> on ' + esc(e.path);
        return '<div><span class="ago">' + ago(e.ts) + ' ago</span><span>' + flag(e.country) + ' ' + esc([e.city, country(e.country)].filter(Boolean).join(', ') || 'Unknown') + ' · ' + esc(e.device || '') + ' · ' + esc(e.source || '') + ' — ' + what + '</span></div>';
      }).join('') : '<div class="empty">No activity in the last 30 minutes</div>';
    });
  }

  // ---------------- goals & funnels ----------------
  function goalsView(view, isCurrent) {
    view.innerHTML = '<div class="card panel"><div class="panel-head"><b>Goals</b><span class="muted" id="gTotal"></span></div><div id="gl"><div class="empty loading" role="status">Loading…</div></div>' +
      (isAdmin() ? '<form class="form" id="gf" style="margin-top:12px;border-top:1px solid var(--line);padding-top:12px"><div class="inline">' +
        '<select class="ctl" name="kind"><option value="event">Custom event</option><option value="page">Page visit</option></select>' +
        '<input class="ctl" name="match" placeholder="Event name or /path (use * as wildcard)" style="flex:1;min-width:220px">' +
        '<input class="ctl" name="name" placeholder="Display name (optional)">' +
        '<button class="btn primary">Add goal</button></div></form>' : '') + '</div>' +
      '<div class="section-title">Funnels</div><div id="fl"><div class="empty loading" role="status">Loading…</div></div>' +
      (isAdmin() ? '<div class="card panel" style="margin-top:12px"><div class="panel-head"><b>New funnel</b></div><form class="form" id="ff"><input class="ctl" name="name" placeholder="Funnel name, e.g. Convert flow"><div id="steps"></div><div class="row-flex"><button type="button" class="btn sm" id="addStep">' + icon('add') + ' Step</button><div class="spacer"></div><button class="btn primary">Create funnel</button></div></form></div>' : '');

    function loadGoals() {
      stats('goals').then(function (r) {
        if (!isCurrent()) return;
        document.getElementById('gTotal').textContent = r.total_visitors ? fmt(r.total_visitors) + ' visitors in period' : '';
        document.getElementById('gl').innerHTML = r.goals.length ? '<table class="t"><tr><th>Goal</th><th>Type</th><th class="r-al">Uniques</th><th class="r-al">Total</th><th class="r-al">Conv. rate</th>' + (isAdmin() ? '<th></th>' : '') + '</tr>' +
          r.goals.map(function (g) { return '<tr><td><b>' + esc(g.name) + '</b><div class="note">' + esc(g.match) + '</div></td><td>' + (g.kind === 'page' ? 'Page' : 'Event') + '</td><td class="r-al">' + fmt(g.visitors) + '</td><td class="r-al">' + fmt(g.completions) + '</td><td class="r-al"><b>' + g.conversion_rate + '%</b></td>' + (isAdmin() ? '<td class="r-al"><button class="btn sm danger" data-dg="' + g.id + '">Delete</button></td>' : '') + '</tr>'; }).join('') + '</table>'
          : '<div class="empty">No goals yet. Goals track conversions like "convert_done" or a visit to /pricing.</div>';
      });
    }
    function loadFunnels() {
      stats('funnels').catch(function () { return []; }).then(function (list) {
        if (!isCurrent()) return;
        var box = document.getElementById('fl');
        if (!list.length) { box.innerHTML = '<div class="card panel"><div class="empty">No funnels yet. A funnel shows where people drop off, e.g. / → /images → convert_done → download.</div></div>'; return; }
        box.innerHTML = list.map(function (f) { return '<div class="card panel" style="margin-bottom:12px" id="fn' + f.id + '"><div class="panel-head"><b>' + esc(f.name) + '</b><span class="row-flex"><span class="muted" id="fc' + f.id + '"></span>' + (isAdmin() ? '<button class="btn sm danger" data-df="' + f.id + '">Delete</button>' : '') + '</span></div><div class="fbody"><div class="empty loading" role="status">Loading…</div></div></div>'; }).join('');
        list.forEach(function (f) {
          stats('funnel', { id: f.id }).then(function (r) {
            document.getElementById('fc' + f.id).textContent = r.conversion_rate + '% complete';
            document.querySelector('#fn' + f.id + ' .fbody').innerHTML = r.steps.map(function (s, i) {
              return '<div class="funnel-step"><span class="muted">' + (i + 1) + '</span><div class="fbar"><span class="fill" style="width:' + Math.max(s.conversion, 0.5) + '%"></span><em>' + esc(s.label) + ' <span class="muted">(' + (s.kind === 'event' ? 'event' : 'page') + ')</span></em></div><span class="num"><b>' + fmt(s.visits) + '</b> <span class="muted">' + s.conversion + '%</span></span><span class="drop note">' + (i ? icon('down') + ' ' + fmt(s.dropoff) + ' dropped (' + s.dropoff_rate + '%)' : 'visits') + '</span></div>';
            }).join('');
          }).catch(function (e) { document.querySelector('#fn' + f.id + ' .fbody').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
        });
      });
    }
    loadGoals(); loadFunnels();
    view.onclick = function (e) {
      var dg = e.target.getAttribute('data-dg'), df = e.target.getAttribute('data-df');
      if (dg && confirm('Delete this goal?')) api('/api/sites/' + S.site + '/goals/' + dg, { method: 'DELETE' }).then(loadGoals);
      if (df && confirm('Delete this funnel?')) api('/api/sites/' + S.site + '/funnels/' + df, { method: 'DELETE' }).then(loadFunnels);
    };
    if (!isAdmin()) return;
    document.getElementById('gf').onsubmit = function (e) {
      e.preventDefault();
      var f = e.target;
      api('/api/sites/' + S.site + '/goals', { method: 'POST', body: { kind: f.kind.value, match: f.match.value, name: f.name.value } }).then(function () { f.reset(); loadGoals(); toast('Goal added'); }, function (x) { toast(x.message); });
    };
    var steps = document.getElementById('steps');
    function addStep(kind, match) {
      var d = document.createElement('div');
      d.className = 'inline step';
      d.innerHTML = '<select class="ctl"><option value="page">Page</option><option value="event">Event</option></select><input class="ctl" placeholder="/path, /images/* or event name" style="flex:1;min-width:200px"><button type="button" class="btn sm" aria-label="Remove step">' + icon('close') + '</button>';
      d.querySelector('select').value = kind || 'page';
      d.querySelector('input').value = match || '';
      d.querySelector('button').onclick = function () { d.remove(); };
      steps.appendChild(d);
    }
    addStep('page', '/'); addStep('page', ''); addStep('event', '');
    document.getElementById('addStep').onclick = function () { addStep('page', ''); };
    document.getElementById('ff').onsubmit = function (e) {
      e.preventDefault();
      var st = Array.prototype.map.call(steps.querySelectorAll('.step'), function (d) { return { kind: d.querySelector('select').value, match: d.querySelector('input').value.trim() }; }).filter(function (s) { return s.match; });
      api('/api/sites/' + S.site + '/funnels', { method: 'POST', body: { name: e.target.name.value || 'Funnel', steps: st } }).then(function () { toast('Funnel created'); goalsView(view, isCurrent); }, function (x) { toast(x.message); });
    };
  }

  // ---------------- journeys ----------------
  function journeysView(view, isCurrent) {
    view.innerHTML = '<div class="grid"><div class="card panel"><div class="panel-head"><b>Most common paths</b><span class="muted" id="jS"></span></div><div id="jP"><div class="empty loading" role="status">Loading…</div></div></div>' +
      '<div class="card panel"><div class="panel-head"><b>Around a page</b><select class="ctl" id="jF"><option value="">Pick a page…</option></select></div><div id="jN"><div class="empty">Pick a page to see where visitors came from and where they went next.</div></div></div></div>';
    stats('breakdown', { dim: 'page', limit: 50 }).then(function (r) {
      var sel = document.getElementById('jF');
      if (!sel) return;
      sel.innerHTML += r.results.map(function (p) { return '<option>' + esc(p.name) + '</option>'; }).join('');
      sel.onchange = function () { if (sel.value) around(sel.value); };
    });
    function around(p) {
      document.getElementById('jN').innerHTML = '<div class="empty loading" role="status">Loading…</div>';
      stats('journeys', { from: p }).then(function (r) {
        document.getElementById('jN').innerHTML = '<div class="section-title" style="margin-top:4px;font-size:13px">Came from</div>' + listRows(r.previous, { metric: 'visits', h1: 'Visits' }) +
          '<div class="section-title" style="font-size:13px">Went next</div>' + listRows(r.next, { metric: 'visits', h1: 'Visits' });
      });
    }
    stats('journeys').then(function (r) {
      if (!isCurrent()) return;
      document.getElementById('jS').textContent = fmt(r.sessions) + ' visits';
      document.getElementById('jP').innerHTML = listRows(r.paths, { metric: 'visits', h1: 'Visits', metric2: 'share', h2: 'Share', fmt2: function (v) { return v + '%'; }, label: function (x) { return esc(x.name).replace(/ → /g, ' <span class="path-arrow">' + icon('arrow') + '</span> '); } });
    });
  }

  // ---------------- performance ----------------
  var VITALS = [['lcp', 'Largest Contentful Paint', 'Loading speed', ms], ['inp', 'Interaction to Next Paint', 'Responsiveness', ms], ['cls', 'Cumulative Layout Shift', 'Visual stability', function (v) { return v == null ? '–' : v.toFixed(3); }], ['fcp', 'First Contentful Paint', 'First render', ms], ['ttfb', 'Time to First Byte', 'Server response', ms]];
  function perfView(view, isCurrent) {
    view.innerHTML = '<div class="stat-row" id="vC"></div><div class="card panel"><div class="panel-head"><b>By page</b><span class="muted">p75 values from real visitors</span></div><div id="vP"><div class="empty loading" role="status">Loading…</div></div></div><div class="card panel" style="margin-top:12px"><div class="panel-head"><b>By device</b></div><div id="vD"></div></div>';
    stats('vitals').then(function (r) {
      if (!isCurrent()) return;
      var o = r.overall;
      document.getElementById('vC').innerHTML = VITALS.map(function (v) {
        var m = o[v[0]];
        return '<div class="card stat"><div class="l">' + v[1] + '</div><div class="v">' + v[3](m.p75) + '</div><div class="s">' + v[2] + ' · p75 ' + (m.rating ? '<span class="pill ' + m.rating + '">' + m.rating.replace('-', ' ') + '</span>' : '') + '</div><div class="dist"><span style="width:' + m.good + '%"></span><span style="width:' + m.needs_improvement + '%"></span><span style="width:' + m.poor + '%"></span></div><div class="s" style="margin-top:4px">' + fmt(m.samples) + ' samples</div></div>';
      }).join('');
      var table = function (rows, first) {
        return rows.length ? '<table class="t"><tr><th>' + first + '</th><th class="r-al">Samples</th>' + VITALS.slice(0, 3).map(function (v) { return '<th class="r-al">' + v[0].toUpperCase() + '</th>'; }).join('') + '<th class="r-al">TTFB</th></tr>' +
          rows.map(function (p) { return '<tr><td>' + esc(p.name) + '</td><td class="r-al">' + fmt(p.samples) + '</td>' + VITALS.slice(0, 3).concat([VITALS[4]]).map(function (v) { var m = p[v[0]]; return '<td class="r-al">' + (m.rating ? '<span class="pill ' + m.rating + '">' + v[3](m.p75) + '</span>' : '–') + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>' : '<div class="empty">No performance data yet</div>';
      };
      document.getElementById('vP').innerHTML = table(r.pages, 'Page');
      document.getElementById('vD').innerHTML = table(r.devices, 'Device');
    });
  }

  // ---------------- crawlers ----------------
  var KIND = { ai_user: ['AI user fetches', 'Someone asked an AI about your page and it fetched it live'], ai_search: ['AI search crawls', 'Indexing for AI search answers'], ai_training: ['AI training crawls', 'Collecting data to train models'], search: ['Search engine crawls', 'Google, Bing and other search indexes'] };
  function crawlersView(view, isCurrent) {
    view.innerHTML = '<div class="stat-row" id="cT"></div><div class="card chart-card"><div class="chart-head"><span>Crawler hits</span><div class="legend"><span><i style="background:var(--violet)"></i>AI</span><span><i style="background:var(--blue)"></i>Search</span><span><i style="background:var(--faint)"></i>Other</span></div></div><svg class="chart" id="cC" style="height:180px"></svg></div>' +
      '<div class="grid"><div class="card panel"><div class="panel-head"><b>Bots</b></div><div id="cB"></div></div><div class="card panel"><div class="panel-head"><b>Most-fetched pages</b></div><div id="cP"></div></div></div><div id="cSetup"></div>';
    stats('crawlers').then(function (r) {
      if (!isCurrent()) return;
      document.getElementById('cT').innerHTML = Object.keys(KIND).map(function (k) { return '<div class="card stat"><div class="l">' + icon({ ai_user: 'visitors', ai_search: 'crawlers', ai_training: 'views_per_visit', search: 'search' }[k]) + KIND[k][0] + '</div><div class="v">' + fmt(r.totals[k]) + '</div><div class="s">' + KIND[k][1] + '</div></div>'; }).join('');
      barChart(document.getElementById('cC'), r.series, ['ai', 'search', 'other'], ['var(--violet)', 'var(--blue)', 'var(--faint)'], function (d) { return d.t + ': ' + d.ai + ' AI · ' + d.search + ' search'; }, r.bucket);
      var kindLabel = { ai_user: 'AI user', ai_search: 'AI search', ai_training: 'AI training', search: 'Search', other: 'Other' };
      document.getElementById('cB').innerHTML = r.bots.length ? '<table class="t"><tr><th>Bot</th><th>Type</th><th class="r-al">Hits</th><th class="r-al">Last seen</th></tr>' + r.bots.map(function (b) { return '<tr><td><b>' + esc(b.bot) + '</b><div class="note">' + esc(b.owner || '') + '</div></td><td>' + kindLabel[b.kind] + '</td><td class="r-al">' + fmt(b.hits) + '</td><td class="r-al">' + ago(b.last_seen) + ' ago</td></tr>'; }).join('') + '</table>' : '<div class="empty">No crawler hits yet</div>';
      document.getElementById('cP').innerHTML = listRows(r.pages, { metric: 'hits', h1: 'Hits', metric2: 'ai_user', h2: 'AI user' });
      var total = r.totals.ai_user + r.totals.ai_search + r.totals.ai_training + r.totals.search + r.totals.other;
      if (!total && isAdmin()) document.getElementById('cSetup').innerHTML = '<div class="card panel" style="margin-top:12px"><b>Bots don\'t run JavaScript, so crawler visits are logged from your server.</b><p class="note">Open Settings → your site → "AI crawler tracking" for a copy-paste snippet (Cloudflare Pages, Next.js, Express).</p></div>';
    });
  }

  // ---------------- settings ----------------
  var TZ = (function () { try { var z = Intl.supportedValuesOf('timeZone'); return z.indexOf('UTC') === -1 ? ['UTC'].concat(z) : z; } catch (e) { return ['UTC', 'America/Chicago', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Tokyo']; } })();
  function snippet(s, opts) {
    return '<script defer src="' + location.origin + '/t.js" data-site="' + s.id + '"' + (s.track_returning ? ' data-returning="true"' : '') + '></script>';
  }
  function copyBox(value) {
    return '<div class="code" data-copy="' + esc(value) + '">' + esc(value) + '<button class="btn sm" type="button" onclick="__footfallCopy(this)">' + icon('copy') + ' Copy</button></div>';
  }

  function settingsView(view) {
    var mcpUrl = location.origin + '/mcp';
    view.innerHTML = '<div class="section-title" style="margin-top:0">Sites</div><div id="sites"></div>' +
      '<div class="card site-card"><b>Add a site</b><form class="form" id="as" style="margin-top:10px"><div class="inline"><input class="ctl" name="domain" placeholder="example.com" required><input class="ctl" name="id" placeholder="id (e.g. example)" required pattern="[a-z0-9][a-z0-9-]*"><select class="ctl" name="timezone">' + TZ.map(function (z) { return '<option' + (z === Intl.DateTimeFormat().resolvedOptions().timeZone ? ' selected' : '') + '>' + esc(z) + '</option>'; }).join('') + '</select><button class="btn primary">Add site</button></div></form></div>' +
      '<div class="section-title">Reports & alerts</div><div class="card site-card" id="notif"><div class="empty loading" role="status">Loading…</div></div>' +
      '<div class="section-title">API keys</div><div class="card site-card" id="keys"></div>' +
      '<div class="section-title">Use with AI agents (MCP)</div><div class="card site-card">' +
      '<p class="note">MCP URL</p>' + copyBox(mcpUrl) +
      '<p class="note">Claude Code · Replace YOUR_KEY with a Footfall API key.</p>' +
      copyBox('claude mcp add --transport http footfall ' + mcpUrl + ' --header "Authorization: Bearer YOUR_KEY"') +
      '<p class="note">Codex · Set FOOTFALL_KEY in your environment and add this to ~/.codex/config.toml.</p>' +
      copyBox('[mcp_servers.footfall]\nurl = "' + mcpUrl + '"\nbearer_token_env_var = "FOOTFALL_KEY"') + '</div>' +
      '<div class="section-title">Data</div><div class="card site-card" id="data"></div>';
    var as = document.getElementById('as');
    as.domain.oninput = function () { if (!as.id.dataset.touched) as.id.value = as.domain.value.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[./]/)[0].replace(/[^a-z0-9-]/g, ''); };
    as.id.oninput = function () { as.id.dataset.touched = '1'; };
    as.onsubmit = function (e) {
      e.preventDefault();
      api('/api/sites', { method: 'POST', body: { domain: as.domain.value, id: as.id.value, timezone: as.timezone.value } }).then(function (s) {
        toast('Site added'); S.site = s.id; boot();
      }, function (x) { toast(x.message); });
    };
    loadSites(); loadNotif(); loadKeys();
  }

  function loadSites() {
    api('/api/sites').then(function (list) {
      var box = document.getElementById('sites');
      if (!box) return;
      ui.dispose(box);
      box.innerHTML = list.length ? list.map(function (s) {
        var share = s.share_token ? location.origin + '/share/' + s.share_token : '';
        var pages = "// functions/_middleware.js  (Cloudflare Pages)\nimport { footfallCrawlers } from 'footfall-analytics/server';\nexport const onRequest = footfallCrawlers({\n  host: '" + location.origin + "',\n  site: '" + s.id + "',\n  key: '" + s.ingest_key + "',\n});";
        return '<div class="card site-card" data-site="' + esc(s.id) + '"><div class="row-flex"><b style="font-size:15px">' + esc(s.name || s.id) + '</b><span class="muted">' + esc(s.domain) + ' · id: ' + esc(s.id) + '</span><div class="spacer"></div><button class="btn sm danger" data-act="delete">Delete</button></div>' +
          '<div class="form" style="margin-top:12px">' +
          '<label>Tracking script, paste into &lt;head&gt;' + copyBox(snippet(s)) + '</label>' +
          '<div class="inline"><label>Timezone<select class="ctl" data-act="tz">' + TZ.map(function (z) { return '<option' + (z === s.timezone ? ' selected' : '') + '>' + esc(z) + '</option>'; }).join('') + '</select></label>' +
          '<label class="switch"><span data-switch="returning"></span>Track returning visitors</label></div>' +
          '<div class="note">Returning visitors stores a random anonymous ID in the visitor\'s browser (localStorage, no cookie). Turning it on updates the snippet above with <code>data-returning="true"</code>, so update it on your site too. It may need a mention in your privacy policy.</div>' +
          '<div class="inline"><label class="switch"><span data-switch="share"></span>Public share link</label>' + (share ? '<button class="btn sm" type="button" data-act="rotate">New link</button>' : '') + '</div>' +
          (share ? copyBox(share) : '') +
          '<details><summary style="cursor:pointer;font-weight:600;color:var(--text)">AI crawler tracking</summary><p class="note">Bots don\'t run JavaScript, so your server sends each bot visit to Footfall in the background. It never slows down your pages. For Cloudflare Pages (FileKit), add this file and run <code>npm i footfall-analytics</code>:</p>' +
          copyBox(pages) + '<p class="note">Ingest key: <code>' + esc(s.ingest_key) + '</code> <button class="btn sm" type="button" data-act="rotkey">Rotate key</button></p></details>' +
          '</div></div>';
      }).join('') : '<div class="card site-card"><div class="empty">No sites yet. Add one below.</div></div>';
      function updateSite(id, body) {
        api('/api/sites/' + id, { method: 'PATCH', body: body }).then(function () {
          toast('Saved'); loadSites(); refreshMe();
        }, function (x) { toast(x.message); loadSites(); });
      }
      box.querySelectorAll('[data-site]').forEach(function (card, i) {
        var site = list[i];
        ui.settingsSwitch(card.querySelector('[data-switch="returning"]'), !!site.track_returning, function (checked) {
          updateSite(site.id, { track_returning: checked });
        });
        ui.settingsSwitch(card.querySelector('[data-switch="share"]'), !!site.share_token, function (checked) {
          updateSite(site.id, { share: checked ? 'on' : 'off' });
        });
      });
      box.onchange = function (e) {
        if (e.target.dataset.act === 'tz') updateSite(e.target.closest('[data-site]').dataset.site, { timezone: e.target.value });
      };
      box.onclick = function (e) {
        var card = e.target.closest('[data-site]'); if (!card) return;
        var id = card.getAttribute('data-site'), act = e.target.getAttribute('data-act');
        if (act === 'rotate') api('/api/sites/' + id, { method: 'PATCH', body: { share: 'rotate' } }).then(loadSites);
        if (act === 'rotkey' && confirm('Rotate the ingest key? Your server snippet must be updated.')) api('/api/sites/' + id, { method: 'PATCH', body: { rotate_ingest_key: true } }).then(loadSites);
        if (act === 'delete' && prompt('This deletes the site and ALL its data. Type the site id to confirm:') === id) api('/api/sites/' + id, { method: 'DELETE' }).then(function () { toast('Site deleted'); S.site = null; boot(); });
      };
    });
  }
  function refreshMe() { api('/api/me').then(function (me) { S.me = me; }); }

  function loadNotif() {
    api('/api/settings').then(function (s) {
      var box = document.getElementById('notif'); if (!box) return;
      var prov = { resend: 'Resend', cloudflare: 'Cloudflare Email', none: 'not configured' }[s.email_provider];
      box.innerHTML = '<form class="form" id="nf">' +
        '<div class="note">Email delivery: <b>' + prov + '</b>' + (s.email_provider === 'none' ? '. Add a <code>RESEND_API_KEY</code> secret or the <code>EMAIL</code> send_email binding (see README).' : '') + '</div>' +
        '<div class="inline"><label class="switch"><span data-switch="report_enabled"></span>Weekly email report (Mondays)</label></div>' +
        '<div class="inline"><label style="flex:1">Report email<input class="ctl" name="report_email" type="email" value="' + esc(s.report_email) + '" placeholder="you@example.com"></label><label style="flex:1">Send from (Cloudflare Email)<input class="ctl" name="email_from" value="' + esc(s.email_from) + '" placeholder="footfall@yourdomain.com"></label></div>' +
        '<div class="inline"><label class="switch"><span data-switch="alerts_enabled"></span>Traffic spike alerts</label></div>' +
        '<div class="inline"><label style="flex:2">Webhook (Discord or Slack)<input class="ctl" name="alert_webhook" value="' + esc(s.alert_webhook) + '" placeholder="https://discord.com/api/webhooks/…"></label><label style="flex:1">Alert email<input class="ctl" name="alert_email" type="email" value="' + esc(s.alert_email) + '" placeholder="defaults to report email"></label></div>' +
        '<div class="inline"><label>Alert when hourly visitors are ×<input class="ctl" name="alert_multiplier" type="number" min="1.5" step="0.5" value="' + esc(s.alert_multiplier) + '" style="width:90px"></label><label>the usual, and at least<input class="ctl" name="alert_min_visitors" type="number" min="1" value="' + esc(s.alert_min_visitors) + '" style="width:90px"></label><span class="muted" style="padding-bottom:8px">visitors</span></div>' +
        '<div class="row-flex"><button class="btn primary">Save</button><button type="button" class="btn" id="te">Send test email</button><button type="button" class="btn" id="ta">Test webhook</button><button type="button" class="btn" id="sr">Send report now</button>' + (S.site ? '<a class="btn" target="_blank" href="/api/sites/' + esc(S.site) + '/report-preview">Preview report</a>' : '') + '</div></form>';
      var f = document.getElementById('nf');
      ['report_enabled', 'alerts_enabled'].forEach(function (key) {
        ui.settingsSwitch(f.querySelector('[data-switch="' + key + '"]'), s[key] === '1', function (checked) {
          s[key] = checked ? '1' : '0';
        });
      });
      f.onsubmit = function (e) {
        e.preventDefault();
        api('/api/settings', { method: 'PUT', body: { report_enabled: s.report_enabled || '0', report_email: f.report_email.value, email_from: f.email_from.value, alerts_enabled: s.alerts_enabled || '0', alert_webhook: f.alert_webhook.value, alert_email: f.alert_email.value, alert_multiplier: f.alert_multiplier.value, alert_min_visitors: f.alert_min_visitors.value } })
          .then(function () { toast('Saved'); }, function (x) { toast(x.message); });
      };
      document.getElementById('te').onclick = function () { api('/api/settings/test-email', { method: 'POST' }).then(function () { toast('Test email sent'); }, function (x) { toast(x.message); }); };
      document.getElementById('ta').onclick = function () { api('/api/settings/test-alert', { method: 'POST' }).then(function () { toast('Webhook works'); }, function (x) { toast(x.message); }); };
      document.getElementById('sr').onclick = function () { api('/api/settings/send-report', { method: 'POST' }).then(function (r) { toast('Report sent for ' + r.sent.length + ' site(s)'); }, function (x) { toast(x.message); }); };
      var data = document.getElementById('data');
      data.innerHTML = '<form class="form" id="df"><div class="inline"><label>Keep raw data for<select class="ctl" name="retention_days">' + [[90, '90 days'], [180, '6 months'], [395, '13 months'], [730, '2 years'], [1825, '5 years']].map(function (o) { return '<option value="' + o[0] + '"' + (String(o[0]) === s.retention_days ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label><button class="btn">Save</button></div><div class="note">Older visits, events and crawler hits are deleted every night. Use Export to keep a CSV copy.</div></form>';
      document.getElementById('df').onsubmit = function (e) { e.preventDefault(); api('/api/settings', { method: 'PUT', body: { retention_days: e.target.retention_days.value } }).then(function () { toast('Saved'); }); };
    });
  }

  function loadKeys() {
    api('/api/keys').then(function (keys) {
      var box = document.getElementById('keys'); if (!box) return;
      box.innerHTML = (keys.length ? '<table class="t"><tr><th>Name</th><th>Key</th><th>Last used</th><th></th></tr>' + keys.map(function (k) { return '<tr><td>' + esc(k.name) + '</td><td><code>' + esc(k.prefix) + '…</code></td><td>' + (k.last_used ? ago(k.last_used) + ' ago' : 'never') + '</td><td class="r-al"><button class="btn sm danger" data-k="' + k.id + '">Revoke</button></td></tr>'; }).join('') + '</table>' : '<div class="note">Use API keys to read your stats from scripts or other apps: <code>Authorization: Bearer footfall_…</code></div>') +
        '<form class="inline" id="kf" style="margin-top:10px"><input class="ctl" name="name" placeholder="Key name, e.g. Weekly script"><button class="btn">Create key</button></form><div id="newkey"></div>';
      box.onclick = function (e) { var id = e.target.getAttribute('data-k'); if (id && confirm('Revoke this key?')) api('/api/keys/' + id, { method: 'DELETE' }).then(loadKeys); };
      document.getElementById('kf').onsubmit = function (e) {
        e.preventDefault();
        api('/api/keys', { method: 'POST', body: { name: e.target.name.value } }).then(function (r) {
          loadKeys();
          setTimeout(function () { var nk = document.getElementById('newkey'); if (nk) nk.innerHTML = '<p class="note">Copy it now, it won\'t be shown again:</p>' + copyBox(r.key) + '<p class="note">Example: <code>curl -H "Authorization: Bearer ' + esc(r.key) + '" "' + location.origin + '/api/v1/stats/overview?site=' + esc(S.site || 'yoursite') + '&amp;period=7d"</code></p>'; }, 150);
        });
      };
    });
  }

  function resizeCharts() {
    if (document.getElementById('chart')) drawMain();
    document.querySelectorAll('svg.chart').forEach(function (chart) {
      if (chart.redraw) chart.redraw();
    });
  }
  boot();
})();
