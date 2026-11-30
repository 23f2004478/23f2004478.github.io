/**
 * Feature: umami (self-hosted, cookieless, opt-in at build time)
 * Included in the bundle ONLY when site.config.json analytics.enabled is true, provider is "umami"
 * and a website_id is set. Loads the tracker from my own Umami server; pageviews, referrer, UTM,
 * country and device are native to Umami and are not duplicated here.
 * Loads nothing when Do Not Track or Global Privacy Control is on (respect_dnt). No cookies, no storage.
 * Custom events via umami.track(name, props), every one carrying placement, host and path:
 *   termly-click, resume-download, email-click, copy-email, linkedin-click, github-click, topmate-click,
 *   orcid-click, project-repo-click, outbound-other, scroll-depth {pct}, search-used, theme-toggle {to}.
 * The search query text is never sent.
 */
(function() {
  'use strict';
  var CFG = __UMAMI_CONFIG__;
  var w = window, d = document, n = navigator, loc = location;
  if (!CFG || !CFG.website_id || !CFG.host || !CFG.script) return;
  if (CFG.respect_dnt !== false) {
    if (n.doNotTrack === '1' || w.doNotTrack === '1' || n.msDoNotTrack === '1' || n.globalPrivacyControl === true) return;
  }

  // Queue track calls until the tracker script has defined window.umami.
  var queue = [];
  function flush() {
    if (!w.umami || typeof w.umami.track !== 'function') return;
    while (queue.length) {
      var q = queue.shift();
      try { w.umami.track(q[0], q[1]); } catch (e) {}
    }
  }
  function track(name, data) {
    try {
      if (w.umami && typeof w.umami.track === 'function') { w.umami.track(name, data); return; }
      if (queue.length < 50) queue.push([name, data]);
    } catch (e) {}
  }

  function inject() {
    try {
      var host = String(CFG.host).replace(/\/+$/, '');
      var s = d.createElement('script');
      s.defer = true;
      s.src = host + '/' + String(CFG.script).replace(/^\/+/, '');
      s.setAttribute('data-website-id', CFG.website_id);
      s.setAttribute('data-host-url', host);
      if (CFG.domains) s.setAttribute('data-domains', CFG.domains);
      if (CFG.respect_dnt !== false) s.setAttribute('data-do-not-track', 'true');
      s.addEventListener('load', flush);
      s.addEventListener('error', function() { queue.length = 0; });
      (d.head || d.documentElement).appendChild(s);
    } catch (e) {}
  }

  // placement: utm_content of the link if present, else the nearest ancestor id (not the page wrapper), else 'page'.
  function placeFor(el, link) {
    try {
      if (link && link.search) {
        var u = new URLSearchParams(link.search).get('utm_content');
        if (u) return u;
      }
    } catch (e) {}
    var node = el;
    while (node && node.nodeType === 1) {
      if (node.id && node.id !== 'main' && node.id !== 'top') return String(node.id);
      node = node.parentNode;
    }
    return 'page';
  }
  function send(name, el, link, extra) {
    var data = {
      placement: placeFor(el, link),
      host: link ? (link.hostname || link.protocol.replace(':', '')) : loc.hostname,
      path: loc.pathname
    };
    if (extra) { for (var k in extra) { data[k] = extra[k]; } }
    track(name, data);
  }

  // Map a link to one of the event names above; '' means an internal link that is not tracked.
  function eventFor(link) {
    var proto = link.protocol;
    if (proto === 'mailto:') return 'email-click';
    if (proto !== 'http:' && proto !== 'https:') return '';
    var host = link.hostname.toLowerCase().replace(/^www\./, '');
    var path = link.pathname || '/';
    if (host === loc.hostname.toLowerCase().replace(/^www\./, '')) {
      return /^\/resume\/[^\/]+\.pdf$/i.test(path) ? 'resume-download' : '';
    }
    if (/\.pdf$/i.test(path) && /^\/resume\//i.test(path)) return 'resume-download';
    if (host === 'termly-iimr.vercel.app') return 'termly-click';
    if (host === 'linkedin.com' || /\.linkedin\.com$/.test(host)) return 'linkedin-click';
    if (host === 'topmate.io') return 'topmate-click';
    if (host === 'orcid.org') return 'orcid-click';
    if (host === 'github.com') {
      var seg = path.split('/').filter(Boolean);
      if (seg[0] && seg[0].toLowerCase() === 'krshnndu') return seg.length === 1 ? 'github-click' : (seg[1].toLowerCase() === 'krshnndu' ? 'github-click' : 'project-repo-click');
      return 'outbound-other';
    }
    if (host === 'krshnndu.github.io') return path.split('/').filter(Boolean).length ? 'project-repo-click' : 'outbound-other';
    return 'outbound-other';
  }

  function ancestor(el, test) {
    var node = el;
    while (node && node.nodeType === 1) {
      if (test(node)) return node;
      node = node.parentNode;
    }
    return null;
  }
  function hasClass(node, c) { return !!(node.classList && node.classList.contains(c)); }
  function isAnchor(node) { return node.tagName === 'A' && node.getAttribute('href') !== null; }
  function isThemeBtn(node) { return hasClass(node, 'theme-btn') || hasClass(node, 'theme-toggle'); }
  function isCopyEmail(node) {
    var ix = node.getAttribute && node.getAttribute('data-ix');
    return !!ix && (' ' + ix + ' ').indexOf(' copy_email ') !== -1 && !isAnchor(node);
  }

  function onClick(e) {
    try {
      var t = e.target;
      if (!t || t.nodeType !== 1) t = t && t.parentNode;
      if (!t) return;
      var a = ancestor(t, isAnchor);
      if (a) {
        var link;
        try { link = new URL(a.href, loc.href); } catch (err) { link = null; }
        var name = link ? eventFor(link) : '';
        if (name) send(name, a, link);
        return;
      }
      var th = ancestor(t, isThemeBtn);
      if (th) {
        var cur = d.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        send('theme-toggle', th, null, { to: cur === 'dark' ? 'light' : 'dark' });
        return;
      }
      var ce = ancestor(t, isCopyEmail);
      if (ce) send('copy-email', ce, null);
    } catch (err) {}
  }

  // Copying the address by hand (selection + copy) also counts as copy-email. Nothing from the selection is sent.
  var lastCopy = 0;
  function onCopy() {
    try {
      var s = String(w.getSelection ? w.getSelection() : '');
      if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(s) && Date.now() - lastCopy > 2000) {
        lastCopy = Date.now();
        send('copy-email', d.activeElement || d.body, null);
      }
    } catch (err) {}
  }

  // Search: the palette input is created lazily by search.js, so listen at the document. Only the fact that a
  // query ran is sent (debounced, once per quiet period), never the text.
  var searchTimer = null;
  function onInput(e) {
    try {
      var t = e.target;
      if (!t || !hasClass(t, 'search-input')) return;
      clearTimeout(searchTimer);
      if (!String(t.value || '').trim()) return;
      searchTimer = setTimeout(function() { send('search-used', t, null); }, 1200);
    } catch (err) {}
  }

  var fired = {}, ticking = false, marks = [25, 50, 75, 100];
  function onScroll() {
    if (ticking) return;
    ticking = true;
    w.requestAnimationFrame(function() {
      ticking = false;
      var el = d.documentElement;
      var max = el.scrollHeight - w.innerHeight;
      var pct = max > 0 ? (w.scrollY / max) * 100 : 0;
      marks.forEach(function(m) {
        if (pct >= m - 0.5 && !fired[m]) { fired[m] = 1; send('scroll-depth', null, null, { pct: m }); }
      });
    });
  }

  inject();
  d.addEventListener('click', onClick, true);
  d.addEventListener('copy', onCopy, true);
  d.addEventListener('input', onInput, true);
  w.addEventListener('scroll', onScroll, { passive: true });
})();
