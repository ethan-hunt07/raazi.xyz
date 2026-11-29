/* Wind tunnel: ideal potential flow around a cylinder that follows the cursor.
   Velocity field for a cylinder of radius R in a uniform stream U∞ = 1 with circulation Γ:
     u = 1 − R²(x² − y²)/r⁴ − Γ·R·y/r²
     v =   −2R²xy/r⁴       + Γ·R·x/r²
   Streamlines are integrated with a midpoint (RK2) step and binned by local speed so colour
   only appears where the air accelerates. */
(function () {
  'use strict';
  var hero = document.querySelector('.hero');
  var c = document.getElementById('flow');
  if (!hero || !c || !c.getContext) return;
  var ctx = c.getContext('2d');
  var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  /* the visitor can also pause motion from the hero (app.js owns the button) */
  var paused = false;
  try { paused = localStorage.getItem('motion') === 'off'; } catch (e) {}
  var reduce = mq.matches || paused;

  var W = 0, H = 0, R = 80, ox = 0, oy = 0, px = null, py = null, first = true;
  var raf = 0, onscreen = true, visible = !document.hidden, G = 0, Gt = 0, ang = 0, t0 = -1, last = 0, phase = 0, boost = 0;
  var BINS = [
    [0.70, 'rgba(236,231,222,.05)'],
    [0.92, 'rgba(236,231,222,.085)'],
    [1.08, 'rgba(236,231,222,.125)'],
    [1.30, 'rgba(226,178,89,.38)'],
    [1.60, 'rgba(205,92,160,.5)'],
    [9.00, 'rgba(96,140,255,.66)']
  ];
  var segs = BINS.map(function () { return []; });
  var tracer = [], pts = [], v = [0, 0];

  /* HUD */
  var hud = {
    g: document.getElementById('hud-g'),
    v: document.getElementById('hud-v'),
    xy: document.getElementById('hud-xy'),
    ms: document.getElementById('hud-ms')
  };
  var peak = 0, cost = 0, frames = 0, hudAt = 0;
  function writeHud(now) {
    if (!hud.g || now - hudAt < 250) return;
    hud.g.textContent = (G >= 0 ? '' : '−') + Math.abs(G).toFixed(2);
    hud.v.textContent = peak.toFixed(2) + ' U∞';
    hud.xy.textContent = Math.round(ox / Math.max(W, 1) * 100) + '%, ' + Math.round(oy / Math.max(H, 1) * 100) + '%';
    hud.ms.textContent = frames ? (cost / frames).toFixed(1) + ' ms' : '— ms';
    cost = 0; frames = 0; hudAt = now;
  }

  function size() {
    var r = c.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    R = Math.max(38, Math.min(120, Math.min(W, H) * 0.1));
    measure();
  }
  /* keep-out boxes: the name, kicker, lede, buttons and HUD, in canvas coordinates */
  var keep = [];
  function measure() {
    var cr = c.getBoundingClientRect();
    keep = [];
    var rg = document.createRange();
    hero.querySelectorAll('.kicker, h1 b, .lede, .cta a, .hud, .motion').forEach(function (el) {
      /* text runs are measured by their glyphs, not their (full-width) block boxes */
      var r;
      if (el.matches('.kicker, h1 b, .lede')) { rg.selectNodeContents(el); r = rg.getBoundingClientRect(); }
      else r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      keep.push([r.left - cr.left, r.top - cr.top, r.right - cr.left + 6, r.bottom - cr.top, el.matches('.hud, .motion')]);
    });
  }
  function avoid(x, y) {
    var pad = R + 22, lo = R + 8, hi = W - R - 8, top = R + 64, bot = H - R - 8;
    x = Math.max(lo, Math.min(hi, x)); y = Math.max(top, Math.min(bot, y));
    for (var pass = 0; pass < 3; pass++) {
      var moved = false;
      for (var i = 0; i < keep.length; i++) {
        var k = keep[i], l = k[0] - pad, t = k[1] - pad, r = k[2] + pad, b = k[3] + pad;
        if (x <= l || x >= r || y <= t || y >= b) continue;
        /* nearest way out that stays on the canvas */
        /* the type only pushes right, up or down, so the body never hides in a pocket left of the name */
        var opts = k[4] ? [[l, y], [x, t]] : [[r, y], [x, t]], best = null, bd = 1e9;
        for (var j = 0; j < opts.length; j++) {
          var o = opts[j];
          if (o[0] < lo || o[0] > hi || o[1] < top || o[1] > bot) continue;
          var d = Math.abs(o[0] - x) + Math.abs(o[1] - y);
          if (d < bd) { bd = d; best = o; }
        }
        if (!best) return null;
        x = best[0]; y = best[1]; moved = true;
      }
      if (!moved) return [x, y];
    }
    return null;
  }
  function vel(x, y) {
    var X = x - ox, Y = y - oy, r2 = X * X + Y * Y, R2 = R * R;
    if (r2 < R2) { var k = R * 1.001 / Math.sqrt(r2 || 1); X *= k; Y *= k; r2 = X * X + Y * Y; }
    var q = R2 / (r2 * r2);
    v[0] = 1 - q * (X * X - Y * Y) - G * R * Y / r2;
    v[1] = -2 * q * X * Y + G * R * X / r2;
  }
  function draw(ms) {
    var start = performance.now();
    var t = ms / 1000, tx, ty, i, b;
    /* the body lives to the right of the type and drifts slowly; the cursor only leans on it */
    var narrow = W < 900;
    var rx = W * (narrow ? 0.8 : 0.75) + W * 0.025 * Math.sin(t * 0.21);
    var ry = H * (narrow ? 0.22 : 0.38) + H * 0.04 * Math.sin(t * 0.29 + 1);
    var rp = avoid(rx, ry); tx = rp ? rp[0] : rx; ty = rp ? rp[1] : ry;
    var ease = 0.05;
    if (px !== null) {
      /* follow the cursor directly; where it is over the type, the body slides along the type's edge */
      var p = avoid(px, py);
      if (!p) { /* boxed in: sit just right of the widest text at this height */
        var edge = 0;
        for (var q = 0; q < keep.length; q++) if (!keep[q][4]) edge = Math.max(edge, keep[q][2]);
        p = avoid(edge + R + 22, py);
      }
      if (p) { tx = p[0]; ty = p[1]; ease = 0.16; } else { tx = ox; ty = oy; }
    }
    if (first) { ox = tx; oy = ty; first = false; } else { ox += (tx - ox) * ease; oy += (ty - oy) * ease; }

    if (t0 < 0) { t0 = ms; last = ms; }
    var dt = Math.min(0.05, (ms - last) / 1000); last = ms;
    phase += dt * (24 + boost); boost *= 0.92;
    G += (Gt - G) * 0.05; ang += G * 0.07;
    var pr = reduce ? 1 : Math.min(1, (ms - t0) / 1500), lim = W * (1 - Math.pow(1 - pr, 3)) + 4;

    ctx.clearRect(0, 0, W, H);
    for (b = 0; b < segs.length; b++) segs[b].length = 0;
    tracer.length = 0;
    peak = 0;

    var n = Math.max(14, Math.round(H / 15)), ds = 7, max = Math.ceil(W / ds * 1.7);
    for (i = 0; i < n; i++) {
      var x = -2, y = (i + 0.5) * H / n; pts.length = 0; pts.push(x, y);
      for (var s = 0; s < max; s++) {
        vel(x, y); var sp = Math.hypot(v[0], v[1]); if (sp < 0.02) break;
        var mx = x + v[0] / sp * ds * 0.5, my = y + v[1] / sp * ds * 0.5;
        vel(mx, my); sp = Math.hypot(v[0], v[1]); if (sp < 0.02) break;
        if (sp > peak) peak = sp;
        var nx = x + v[0] / sp * ds, ny = y + v[1] / sp * ds;
        var dx = nx - ox, dy = ny - oy, d = Math.hypot(dx, dy);
        if (d < R) { nx = ox + dx / d * R * 1.002; ny = oy + dy / d * R * 1.002; }
        b = 0; while (sp > BINS[b][0]) b++;
        segs[b].push(x, y, nx, ny);
        x = nx; y = ny; pts.push(x, y);
        if (x > lim || y < -30 || y > H + 30) break;
      }
      var len = pts.length / 2;
      if (len > 12 && !reduce && i % 2 === 0) for (var j = 0; j < 1; j++) {
        var k0 = Math.floor(phase + (i * 0.37 + j * 0.5) * len) % len;
        var k1 = Math.min(k0 + 6, len - 1);
        if (k1 > k0) { tracer.push(pts[k0 * 2], pts[k0 * 2 + 1]); for (var k = k0 + 1; k <= k1; k++) tracer.push(pts[k * 2], pts[k * 2 + 1]); tracer.push(NaN, NaN); }
      }
    }
    ctx.lineCap = 'round';
    for (b = 0; b < segs.length; b++) {
      var a = segs[b]; if (!a.length) continue;
      ctx.beginPath();
      for (i = 0; i < a.length; i += 4) { ctx.moveTo(a[i], a[i + 1]); ctx.lineTo(a[i + 2], a[i + 3]); }
      ctx.lineWidth = b > 2 ? 1.25 : 1; ctx.strokeStyle = BINS[b][1]; ctx.stroke();
    }
    /* tracers: short bright dashes riding each streamline */
    ctx.beginPath(); var pen = false;
    for (i = 0; i < tracer.length; i += 2) {
      if (tracer[i] !== tracer[i]) { pen = false; continue; }
      if (pen) ctx.lineTo(tracer[i], tracer[i + 1]); else { ctx.moveTo(tracer[i], tracer[i + 1]); pen = true; }
    }
    ctx.lineWidth = 1.25; ctx.strokeStyle = 'rgba(236,231,222,.28)'; ctx.stroke();
    /* a faint titanium halo where the boundary layer runs fastest */
    var halo = ctx.createRadialGradient(ox, oy, R * 0.98, ox, oy, R * 1.55);
    halo.addColorStop(0, 'rgba(96,140,255,.09)');
    halo.addColorStop(0.4, 'rgba(205,92,160,.04)');
    halo.addColorStop(1, 'rgba(226,178,89,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(ox, oy, R * 1.55, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#090b10'; ctx.beginPath(); ctx.arc(ox, oy, R * 0.97, 0, Math.PI * 2); ctx.fill();
    /* the body in the tunnel */
    ctx.beginPath(); ctx.arc(ox, oy, R * 0.975, 0, Math.PI * 2);
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(236,231,222,.2)'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ox - 5, oy); ctx.lineTo(ox + 5, oy); ctx.moveTo(ox, oy - 5); ctx.lineTo(ox, oy + 5);
    ctx.strokeStyle = 'rgba(236,231,222,.35)'; ctx.stroke();
    if (Math.abs(G) > 0.02) { /* spin marks on the cylinder */
      ctx.beginPath();
      for (i = 0; i < 3; i++) { var a2 = ang + i * 2.0944; ctx.moveTo(ox + Math.cos(a2) * R * 0.86, oy + Math.sin(a2) * R * 0.86); ctx.lineTo(ox + Math.cos(a2) * R * 0.975, oy + Math.sin(a2) * R * 0.975); }
      ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(226,178,89,' + Math.min(0.9, Math.abs(G)) + ')'; ctx.stroke();
    }
    cost += performance.now() - start; frames++;
    writeHud(start);
  }
  function loop(ms) { draw(ms); raf = visible && !reduce ? requestAnimationFrame(loop) : 0; }
  function start() { if (!raf && !reduce && visible) raf = requestAnimationFrame(loop); }
  function still() { first = true; hudAt = 0; draw(performance.now()); }

  size();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  if (reduce) still(); else start();

  var rz = 0;
  window.addEventListener('resize', function () {
    cancelAnimationFrame(rz);
    rz = requestAnimationFrame(function () { size(); if (reduce) still(); });
  });
  hero.addEventListener('pointerenter', measure);
  hero.addEventListener('pointermove', function (e) {
    var r = c.getBoundingClientRect(); px = e.clientX - r.left; py = e.clientY - r.top;
    if (reduce) { G = Gt; still(); }
  });
  ['pointerleave', 'pointerup', 'pointercancel'].forEach(function (ev) {
    hero.addEventListener(ev, function (e) { if (ev !== 'pointerup' || e.pointerType !== 'mouse') px = null; });
  });
  hero.addEventListener('click', function (e) {
    if (e.target.closest('a, button')) return;
    Gt = Gt ? 0 : 1.1;
    if (reduce) { G = Gt; still(); }
  });
  var sy = window.scrollY;
  window.addEventListener('scroll', function () { boost = Math.min(160, boost + Math.abs(window.scrollY - sy) * 0.9); sy = window.scrollY; }, { passive: true });
  /* run only while the hero is on screen and the tab is in front */
  function seen() { visible = onscreen && !document.hidden; if (visible) start(); }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (en) { onscreen = en[0].isIntersecting; seen(); }).observe(hero);
  }
  document.addEventListener('visibilitychange', seen);
  function calm() {
    reduce = mq.matches || paused;
    if (reduce) { cancelAnimationFrame(raf); raf = 0; still(); } else start();
  }
  mq.addEventListener && mq.addEventListener('change', calm);
  window.addEventListener('motion', function (e) { paused = !!e.detail; calm(); });
})();
