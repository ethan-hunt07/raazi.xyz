/* Page behaviour: nav state, scroll progress, reveal, counters, spotlight, copy, command palette. */
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  document.documentElement.classList.add('js');
  $$('[data-mod]').forEach(function (k) { k.textContent = isMac ? '⌘K' : 'Ctrl K'; });

  /* ---------- pause motion: hero flow, failover packets and looping diagram dashes ----------
     flow.js and lab.js read the same stored choice on load and listen for the 'motion' event */
  var still = false, mBtn = $('[data-motion]');
  try { still = localStorage.getItem('motion') === 'off'; } catch (e) {}
  function setMotion(off, save) {
    still = off;
    document.documentElement.classList.toggle('still', off);
    if (mBtn) $('.mt', mBtn).textContent = off ? 'Play motion' : 'Pause motion';
    if (!save) return;
    try { if (off) localStorage.setItem('motion', 'off'); else localStorage.removeItem('motion'); } catch (e) {}
    window.dispatchEvent(new CustomEvent('motion', { detail: off }));
  }
  setMotion(still, false);
  if (mBtn) mBtn.addEventListener('click', function () { setMotion(!still, true); });

  /* ---------- toast ---------- */
  var toastEl = $('#toast'), toastT = 0;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('show'); }, 2200);
  }

  /* ---------- nav + progress (one rAF-throttled scroll handler) ---------- */
  var nav = $('#nav'), bar = $('#progress'), hero = $('.hero'), ticking = false;
  function onScroll() {
    ticking = false;
    var y = window.scrollY, h = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.transform = 'scaleX(' + (h > 0 ? Math.min(1, y / h) : 0) + ')';
    nav.classList.toggle('solid', y > hero.offsetHeight - 80);
    /* safety net: a fast flick can skip an element between observer checks, so anything
       already at or above the viewport is shown immediately */
    var vh = window.innerHeight;
    $$('.pre').forEach(function (el) { if (el.getBoundingClientRect().top < vh) { el.classList.add('in'); el.classList.remove('pre'); } });
    $$('.fig:not(.on), .lanes:not(.on)').forEach(function (el) { if (el.getBoundingClientRect().top < vh * .9) el.classList.add('on'); });
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();

  /* active section in nav */
  var links = $$('.nav nav a[href^="#"]');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (en) {
      en.forEach(function (e) {
        if (!e.isIntersecting) return;
        links.forEach(function (a) { a.setAttribute('aria-current', a.getAttribute('href') === '#' + e.target.id ? 'true' : 'false'); });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    ['top', 'work', 'systems', 'lab', 'experience', 'contact'].forEach(function (id) { var el = document.getElementById(id); if (el) io.observe(el); });
  }

  /* ---------- reveal: only elements that start below the fold, so nothing flashes ---------- */
  if (!reduce && 'IntersectionObserver' in window) {
    var targets = $$('.statement p, .tracks, .metric, .case > div, .sub, .sys-lead, .sys-card, .panel, .timeline > li, .cv aside, #projects .rows li, .hello, .links');
    var rev = new IntersectionObserver(function (en) {
      en.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        e.target.classList.remove('pre');
        rev.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px 4% 0px' });
    targets.forEach(function (el, i) {
      if (el.getBoundingClientRect().top > window.innerHeight) {
        el.classList.add('pre');
        el.style.transitionDelay = (i % 4) * 70 + 'ms';
        rev.observe(el);
      }
    });
  }

  /* ---------- figures draw themselves in when they reach the viewport ---------- */
  var figs = $$('.fig, .lanes');
  figs.forEach(function (f) {
    $$('.bx, .hs, .unit', f).forEach(function (el, i) { el.style.transitionDelay = Math.min(i * 60, 900) + 'ms'; });
    $$('path.draw', f).forEach(function (el, i) { el.style.transitionDelay = (250 + i * 70) + 'ms'; });
  });
  if (!reduce && 'IntersectionObserver' in window) {
    var fio = new IntersectionObserver(function (en) {
      en.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('on'); fio.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -12% 0px' });
    figs.forEach(function (f) { fio.observe(f); });
  } else figs.forEach(function (f) { f.classList.add('on'); });

  /* ---------- systems: diagram hotspots <-> cards ---------- */
  var ana = $('#anatomy'), cards = $$('.sys-card');
  if (ana) {
    var spots = $$('.hs', ana);
    var light = function (k) {
      ana.classList.toggle('focus', !!k);
      spots.forEach(function (g) { g.classList.toggle('lit', g.getAttribute('data-k') === k); });
      cards.forEach(function (c) { c.classList.toggle('lit', c.getAttribute('data-k') === k); });
    };
    cards.forEach(function (c) {
      var k = c.getAttribute('data-k');
      c.addEventListener('pointerenter', function () { light(k); });
      c.addEventListener('pointerleave', function () { light(null); });
      c.addEventListener('focus', function () { light(k); });
      c.addEventListener('blur', function () { light(null); });
    });
    spots.forEach(function (g) {
      var k = g.getAttribute('data-k');
      g.addEventListener('pointerenter', function () { light(k); });
      g.addEventListener('pointerleave', function () { light(null); });
      g.addEventListener('click', function () {
        var c = $('.sys-card[data-k="' + k + '"]');
        if (c) { c.classList.remove('pre'); c.classList.add('in'); c.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); c.focus({ preventScroll: true }); }
      });
    });
  }

  /* ---------- count-up metrics ---------- */
  function fmt(n) { return n.toLocaleString('en-US'); }
  if (!reduce && 'IntersectionObserver' in window) {
    var cio = new IntersectionObserver(function (en) {
      en.forEach(function (e) {
        if (!e.isIntersecting) return;
        cio.unobserve(e.target);
        var el = e.target, to = +el.getAttribute('data-count'), suf = el.getAttribute('data-suffix') || '', t0 = performance.now();
        (function step(now) {
          var k = Math.min(1, (now - t0) / 1400), eased = 1 - Math.pow(1 - k, 4);
          el.textContent = fmt(Math.round(to * eased)) + suf;
          if (k < 1) requestAnimationFrame(step);
        })(t0);
      });
    }, { threshold: .6 });
    $$('[data-count]').forEach(function (el) { if (el.getBoundingClientRect().top > window.innerHeight * .9) cio.observe(el); });
  }

  /* ---------- pointer spotlight on rows and case studies ---------- */
  $$('.row, .case').forEach(function (el) {
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect();
      el.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      el.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  });

  /* ---------- copy email ---------- */
  function copy(text) {
    var done = function () { toast('Copied ' + text); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, function () { toast(text); });
    else toast(text);
  }
  $$('[data-copy]').forEach(function (b) { b.addEventListener('click', function () { copy(b.getAttribute('data-copy')); }); });

  /* ---------- résumé preview (falls back to opening the PDF without JS) ---------- */
  var cvd = $('#resume-dlg'), cvImg = $('#resume-img');
  function showResume() {
    if (!cvd || typeof cvd.showModal !== 'function') { window.open('/resume.pdf', '_blank', 'noopener'); return; }
    if (!cvImg.getAttribute('src')) cvImg.setAttribute('src', '/assets/img/resume.png?v=1');
    document.documentElement.classList.add('modal-open');
    cvd.showModal();
    $('.paper', cvd).scrollTop = 0;
  }
  if (cvd) {
    cvd.addEventListener('close', function () { document.documentElement.classList.remove('modal-open'); $('.paper', cvd).classList.remove('zoomed'); });
    cvImg.addEventListener('click', function (e) {
      var paper = cvImg.parentNode, r = cvImg.getBoundingClientRect();
      var fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      paper.classList.toggle('zoomed');
      /* keep the spot that was clicked under the pointer */
      requestAnimationFrame(function () {
        var n = cvImg.getBoundingClientRect();
        paper.scrollLeft += (n.left + fx * n.width) - e.clientX;
        paper.scrollTop += (n.top + fy * n.height) - e.clientY;
      });
    });
    cvd.addEventListener('click', function (e) { if (e.target === cvd) cvd.close(); });
    $('[data-close]', cvd).addEventListener('click', function () { cvd.close(); });
    $$('[data-resume]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; /* let people open it in a tab */
        e.preventDefault(); showResume();
      });
    });
  }

  /* ---------- command palette ---------- */
  var dlg = $('#palette'), q = $('#palette-q'), list = $('#palette-list');
  if (!dlg || typeof dlg.showModal !== 'function') { $$('[data-open-palette]').forEach(function (b) { b.hidden = true; }); return; }
  function go(id) { return function () { var el = document.getElementById(id); if (el) { el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); history.replaceState(null, '', '#' + id); } }; }
  function open(url) { return function () { window.open(url, '_blank', 'noopener'); }; }
  var CMDS = [
    { label: 'Applied AI', hint: 'Section', run: go('work'), keys: 'work projects case studies orbit llm agents' },
    { label: 'Systems: high availability', hint: 'Section', run: go('systems'), keys: 'ha failover firewall sync c linux cgroups' },
    { label: 'Lab: failover simulator', hint: 'Interactive', run: function () { go('ha')(); setTimeout(function () { var b = $('[data-ha="kill"]'); b && b.focus({ preventScroll: true }); }, 500); }, keys: 'ha high availability' },
    { label: 'Lab: run a bug through Orbit', hint: 'Interactive', run: function () { go('orbit')(); setTimeout(function () { var b = $('[data-orbit="run"]'); b && b.focus({ preventScroll: true }); }, 500); }, keys: 'agent pipeline' },
    { label: 'Experience', hint: 'Section', run: go('experience'), keys: 'resume cv timeline skills' },
    { label: 'Side projects', hint: 'Section', run: go('projects'), keys: 'github open source' },
    { label: 'Contact', hint: 'Section', run: go('contact'), keys: 'email hire' },
    { label: 'Copy email address', hint: 'Action', run: function () { copy('7raazi7@gmail.com'); }, keys: 'mail' },
    { label: 'View résumé', hint: 'Preview', run: function () { showResume(); }, keys: 'resume cv preview' },
    { label: 'Download résumé (PDF)', hint: 'Action', run: function () { var a = document.createElement('a'); a.href = '/resume.pdf'; a.download = 'Sheikh_Raazi_Resume.pdf'; a.click(); }, keys: 'resume cv pdf' },
    { label: 'Open LinkedIn', hint: 'Link', run: open('https://linkedin.com/in/raazi-sheikh'), keys: 'career' },
    { label: 'Open GitHub', hint: 'Link', run: open('https://github.com/ethan-hunt07'), keys: 'code' },
    { label: 'Pause or play motion', hint: 'Action', run: function () { setMotion(!still, true); }, keys: 'animation stop reduce motion' },
    { label: 'Back to top', hint: 'Navigate', run: go('top'), keys: 'home hero' }
  ];
  var shown = CMDS, sel = 0;
  function render() {
    var term = q.value.trim().toLowerCase();
    shown = CMDS.filter(function (c) { return !term || (c.label + ' ' + c.keys + ' ' + c.hint).toLowerCase().indexOf(term) > -1; });
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.textContent = '';
    if (!shown.length) { var li = document.createElement('li'); li.className = 'empty'; li.textContent = 'No matches'; list.appendChild(li); q.removeAttribute('aria-activedescendant'); return; }
    shown.forEach(function (c, i) {
      var li = document.createElement('li');
      li.id = 'cmd-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', i === sel ? 'true' : 'false');
      var a = document.createElement('span'); a.textContent = c.label;
      var b = document.createElement('span'); b.className = 'label'; b.textContent = c.hint;
      li.append(a, b);
      li.addEventListener('click', function () { exec(i); });
      li.addEventListener('pointermove', function () { if (sel !== i) { sel = i; mark(); } });
      list.appendChild(li);
    });
    q.setAttribute('aria-activedescendant', 'cmd-' + sel);
  }
  function mark() {
    $$('li[role="option"]', list).forEach(function (li, i) { li.setAttribute('aria-selected', i === sel ? 'true' : 'false'); });
    q.setAttribute('aria-activedescendant', 'cmd-' + sel);
    var cur = document.getElementById('cmd-' + sel); cur && cur.scrollIntoView({ block: 'nearest' });
  }
  function exec(i) { var c = shown[i]; if (!c) return; dlg.close(); c.run(); }
  function show() { if (dlg.open) return; q.value = ''; sel = 0; render(); dlg.showModal(); q.focus(); }

  $$('[data-open-palette]').forEach(function (b) { b.addEventListener('click', show); });
  q.addEventListener('input', function () { sel = 0; render(); });
  q.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, shown.length); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + shown.length) % Math.max(1, shown.length); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); exec(sel); }
  });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  document.addEventListener('keydown', function (e) {
    var t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); dlg.open ? dlg.close() : show(); }
    else if (e.key === '/' && !typing && !dlg.open) { e.preventDefault(); show(); }
  });

  /* ---------- hello, fellow engineer ---------- */
  if (window.console && console.log) {
    console.log('%cHi, you opened the console.', 'font: 20px Georgia, serif; font-style: italic; color: #e2b259');
    console.log('This site is plain HTML, CSS and JS, with no framework and no build step.\nThe hero integrates streamlines of potential flow around a cylinder with an RK2 step, live on every frame.\nSource: https://github.com/ethan-hunt07/raazi.xyz · Say hi: 7raazi7@gmail.com');
  }
})();
