/* Lab: two small simulations of systems described on this page.
   1. An active/standby firewall pair: heartbeats, takeover after missed beats, a cloud route
      handoff, and hash-based config sync that only ships the sections that changed.
   2. A bug moving through Orbit's eight checkpointed stages, with interruption, resume and an
      engineer approval gate. */
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* "Pause motion" (app.js) stops the looping visuals; the simulations themselves keep working */
  var paused = false;
  try { paused = localStorage.getItem('motion') === 'off'; } catch (e) {}
  window.addEventListener('motion', function (e) { paused = !!e.detail; });
  var $ = function (s, r) { return (r || document).querySelector(s); };

  /* ---------- shared: log + helpers ---------- */
  function Logger(el) {
    var t0 = performance.now(), touched = false;
    return {
      reset: function () { el.textContent = ''; t0 = performance.now(); },
      /* the clock starts when the visitor first interacts, not when the page loaded */
      touch: function () { if (!touched) { touched = true; t0 = performance.now(); } },
      add: function (msg, kind) {
        var s = (performance.now() - t0) / 1000;
        var li = document.createElement('li');
        if (kind) li.className = kind;
        var time = document.createElement('time');
        time.textContent = (s < 10 ? '0' : '') + s.toFixed(1) + 's';
        var span = document.createElement('span');
        span.textContent = msg;
        li.append(time, span);
        el.appendChild(li);
        while (el.children.length > 80) el.removeChild(el.firstChild);
        el.scrollTop = el.scrollHeight;
      }
    };
  }
  /* FNV-1a, 32-bit: cheap, stable, good enough to fingerprint config text */
  function fnv(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function onScreen(el, cb) {
    if (!('IntersectionObserver' in window)) { cb(true); return; }
    new IntersectionObserver(function (en) { cb(en[0].isIntersecting); }, { rootMargin: '120px' }).observe(el);
  }

  /* =====================================================================
     1. High-availability pair
     ===================================================================== */
  (function () {
    var root = $('#ha');
    if (!root) return;
    var log = Logger($('#ha-log'));
    var els = {
      a: $('#ha-a'), b: $('#ha-b'), link: $('#ha-link'), beat: $('#ha-beat'), path: $('#ha-path'),
      pkt: $('#ha-pkt'), route: $('#ha-route'), state: $('#ha-state'), linkLabel: $('#ha-linklabel')
    };
    var btn = {};
    root.querySelectorAll('[data-ha]').forEach(function (b) { btn[b.getAttribute('data-ha')] = b; });

    var SECTIONS = ['interfaces', 'access-lists', 'nat', 'routes', 'vpn', 'logging'];
    var SECTION_KB = { 'interfaces': 6.2, 'access-lists': 21.4, 'nat': 5.1, 'routes': 7.8, 'vpn': 4.9, 'logging': 2.6 };
    var FULL_KB = Object.keys(SECTION_KB).reduce(function (s, k) { return s + SECTION_KB[k]; }, 0);
    var PATHS = { a: 'M280 62 C 280 110, 135 100, 135 150', b: 'M280 62 C 280 110, 425 100, 425 150' };
    var EDITS = [
      ['access-lists', 'permit tcp any host 10.0.4.12 eq 443'],
      ['nat', 'nat (inside,outside) dynamic interface'],
      ['routes', 'route outside 0.0.0.0 0.0.0.0 203.0.113.1'],
      ['access-lists', 'deny ip 198.51.100.0/24 any log'],
      ['vpn', 'crypto ikev2 policy 20 encryption aes-gcm-256'],
      ['logging', 'logging host inside 10.0.9.5'],
      ['interfaces', 'interface Gi0/3 mtu 9000']
    ];
    var S, beatTimer = 0, visible = false, editIx = 0;

    function freshConfig() {
      var c = {};
      SECTIONS.forEach(function (s) { c[s] = [s + ' baseline']; });
      return c;
    }
    function cloneCfg(c) { var o = {}; for (var k in c) o[k] = c[k].slice(); return o; }
    function hashOf(u) { return fnv(SECTIONS.map(function (s) { return s + ':' + u.cfg[s].join('\n'); }).join('|')); }
    function sectionDiff(src, dst) {
      return SECTIONS.filter(function (s) { return fnv(src.cfg[s].join('\n')) !== fnv(dst.cfg[s].join('\n')); });
    }

    function reset() {
      S = {
        a: { id: 'a', name: 'FW-A', role: 'active', alive: true, cfg: freshConfig(), v: 1 },
        b: { id: 'b', name: 'FW-B', role: 'standby', alive: true, cfg: freshConfig(), v: 1 },
        link: true, missed: 0, active: 'a'
      };
      log.reset();
      log.add('Pair formed. FW-A active, FW-B standby. Config hashes match: #' + hashOf(S.a) + '.', 'ok');
      render();
    }
    function other(id) { return id === 'a' ? 'b' : 'a'; }
    function active() { return S[S.active]; }
    function standby() { return S[other(S.active)]; }

    function render() {
      ['a', 'b'].forEach(function (id) {
        var u = S[id], g = els[id];
        g.setAttribute('class', 'node ' + (u.alive ? u.role : 'down'));
        var texts = g.querySelectorAll('text');
        texts[1].textContent = u.alive ? (u.role === 'active' ? 'Active' : 'Standby') : 'Failed';
        texts[2].textContent = 'CFG v' + u.v;
        texts[3].textContent = '#' + hashOf(u);
      });
      els.link.setAttribute('class', 'link' + (S.link ? '' : ' down'));
      els.linkLabel.textContent = S.link ? 'LINK' : 'LINK DOWN';
      els.path.setAttribute('d', PATHS[S.active]);
      els.route.textContent = '10.0.0.0/16 → fw-' + S.active;
      var st = !active().alive ? 'Detecting failure' : (!standby().alive ? 'Degraded, no standby' : (!S.link ? 'Link down' : 'Healthy'));
      els.state.textContent = st;
      btn.recover.disabled = S.a.alive && S.b.alive;
      btn.kill.disabled = !active().alive || !standby().alive;
      btn.link.textContent = S.link ? 'Cut failover link' : 'Restore failover link';
    }

    function sync(from, to, reason) {
      var diff = sectionDiff(from, to);
      var hf = hashOf(from), ht = hashOf(to);
      if (hf === ht) {
        log.add(reason + ': #' + hf + ' = #' + ht + '. Hashes match, full sync skipped (0 KB).', 'ok');
        return;
      }
      var kb = diff.reduce(function (s, k) { return s + SECTION_KB[k]; }, 0);
      log.add(reason + ': #' + hf + ' ≠ #' + ht + '. ' + diff.length + ' of ' + SECTIONS.length + ' sections differ (' + diff.join(', ') + ').', 'warn');
      diff.forEach(function (s) { to.cfg[s] = from.cfg[s].slice(); });
      to.v = from.v;
      log.add('Sent ' + kb.toFixed(1) + ' KB instead of ' + FULL_KB.toFixed(1) + ' KB (' + Math.round((1 - kb / FULL_KB) * 100) + '% less). Standby now #' + hashOf(to) + '.', 'ok');
    }

    function pushConfig() {
      var a = active();
      if (!a.alive) { log.add('No active unit to accept the change.', 'bad'); return; }
      var e = EDITS[editIx++ % EDITS.length];
      a.cfg[e[0]].push(e[1]); a.v++;
      log.add(a.name + ' applied "' + e[1] + '" to ' + e[0] + '. CFG v' + a.v + ', #' + hashOf(a) + '.', 'info');
      var s = standby();
      if (s.alive && S.link) sync(a, s, 'Replicating to ' + s.name);
      else log.add('Peer unreachable. Change held on ' + a.name + ' until the pair reconnects.', 'warn');
      render();
    }

    function toggleLink() {
      S.link = !S.link;
      if (!S.link) {
        log.add('Failover link cut. Heartbeats stop crossing the link.', 'bad');
        log.add('Both units still see each other on data interfaces, so neither takes over. That avoids split-brain.', 'info');
      } else {
        log.add('Failover link restored.', 'ok');
        if (active().alive && standby().alive) sync(active(), standby(), 'Comparing checksums');
      }
      render();
    }

    function killActive() {
      var a = active();
      a.alive = false; S.missed = 0;
      log.add(a.name + ' crashed. Data plane on ' + a.name + ' is down.', 'bad');
      render();
    }

    function recover() {
      var dead = !S.a.alive ? S.a : S.b;
      dead.alive = true; dead.role = 'standby';
      log.add(dead.name + ' rebooted and rejoined as standby with CFG v' + dead.v + '.', 'info');
      if (S.link) sync(active(), dead, 'Comparing checksums');
      else log.add('Failover link is down, so sync waits for it.', 'warn');
      render();
    }

    /* heartbeat clock */
    function animateBeat(fromId) {
      if (reduce || paused) return;
      var x0 = fromId === 'a' ? 230 : 330, x1 = fromId === 'a' ? 330 : 230, t0 = performance.now();
      els.beat.setAttribute('opacity', '1');
      (function step(now) {
        var k = Math.min(1, (now - t0) / 420);
        els.beat.setAttribute('cx', x0 + (x1 - x0) * k);
        if (k < 1) requestAnimationFrame(step); else els.beat.setAttribute('opacity', '0');
      })(t0);
    }
    function tick() {
      var a = active(), s = standby();
      if (a.alive && s.alive && S.link) { animateBeat(a.id); return; }
      if (!a.alive && s.alive) {
        S.missed++;
        if (S.missed < 3) { log.add(s.name + ': missed heartbeat ' + S.missed + ' of 3.', 'warn'); render(); return; }
        log.add(s.name + ': missed heartbeat 3 of 3. Peer declared failed.', 'bad');
        a.role = 'standby'; s.role = 'active'; S.active = s.id; S.missed = 0;
        log.add(s.name + ': Standby → Active. It already holds config #' + hashOf(s) + ', so it takes over with no reload.', 'ok');
        log.add('Cloud handoff: route 10.0.0.0/16 now points to fw-' + s.id + '. Traffic moved.', 'ok');
        render();
      }
    }

    /* packet riding the route */
    var pk = 0;
    function packets(now) {
      if (!visible || reduce || paused) { pk = 0; return; }
      var len = els.path.getTotalLength(), k = (now / 1400) % 1;
      var p = els.path.getPointAtLength(len * k);
      var up = active().alive;
      els.pkt.setAttribute('cx', p.x); els.pkt.setAttribute('cy', p.y);
      els.pkt.setAttribute('opacity', up ? (k < .9 ? 1 : (1 - k) * 10) : (k < .5 ? 1 - k * 2 : 0));
      pk = requestAnimationFrame(packets);
    }

    onScreen(root, function (on) {
      visible = on;
      clearInterval(beatTimer);
      if (on) { beatTimer = setInterval(tick, 700); if (!pk) pk = requestAnimationFrame(packets); }
    });
    window.addEventListener('motion', function () { if (visible && !pk) pk = requestAnimationFrame(packets); });

    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ha]'); if (!b) return;
      log.touch();
      ({ config: pushConfig, link: toggleLink, kill: killActive, recover: recover, reset: reset })[b.getAttribute('data-ha')]();
    });
    reset();
  })();

  /* =====================================================================
     2. A bug through Orbit
     ===================================================================== */
  (function () {
    var root = $('#orbit');
    if (!root) return;
    var log = Logger($('#orbit-log'));
    var items = Array.prototype.slice.call(root.querySelectorAll('#pipe li'));
    var stateEl = $('#orbit-state'), tok = $('#tok'), bar = $('#tokbar');
    var btn = {};
    root.querySelectorAll('[data-orbit]').forEach(function (b) { btn[b.getAttribute('data-orbit')] = b; });
    var NAMES = ['Intake', 'Workspace', 'Diagnose', 'Patch', 'Build', 'Test', 'Review', 'Submit'];
    var BUDGET = 24000;
    var run = null; /* { id, next, checkpoint, retries, resumes } */
    var gen = 0;

    function sleep(ms) { return new Promise(function (r) { setTimeout(r, reduce ? Math.min(ms, 120) : ms); }); }
    function set(i, cls) { items[i].className = cls || ''; }
    function tokens(n) {
      tok.textContent = n.toLocaleString('en-US') + ' / ' + BUDGET.toLocaleString('en-US') + ' tokens';
      bar.style.transform = 'scaleX(' + Math.min(1, n / BUDGET) + ')';
    }
    function buttons(mode) {
      btn.run.disabled = mode === 'running' || mode === 'interrupted' || mode === 'approval';
      btn.interrupt.disabled = mode !== 'running';
      btn.resume.disabled = mode !== 'interrupted';
      btn.approve.disabled = mode !== 'approval';
      stateEl.textContent = { idle: 'Idle', running: 'Running', interrupted: 'Interrupted', approval: 'Awaiting approval', done: 'Shipped' }[mode];
    }

    var STAGES = [
      async function (g) {
        log.add('Fetched ' + run.id + ': description, 3 crash logs, 2 linked diagnostics.');
        await sleep(650); if (g !== gen) return false;
        log.add('Brief: symptom is standby reload during link flap. 3 competing hypotheses, 2 evidence gaps.', 'info');
        return true;
      },
      async function (g) {
        log.add('Workspace synced at revision 7f3c2a1. Build environment ready.');
        await sleep(500); return g === gen;
      },
      async function (g) {
        log.add('Loaded 4 troubleshooting skills matched to the ha component.');
        var n = 0;
        for (var k = 0; k < 6; k++) { await sleep(160); if (g !== gen) return false; n += 2600 + Math.round(Math.random() * 400); tokens(n); }
        log.add('MCP: crash excerpt, git log for ha_state.c, 2 prior findings. Ranked 41 items, kept 18.', 'info');
        await sleep(500); if (g !== gen) return false;
        log.add('First pass inconclusive: crash points at sync, but no state transition explains it.', 'warn');
        log.add('Bounded retry 1 of 1: widening to the related component (link monitor).', 'warn');
        run.retries++;
        for (k = 0; k < 3; k++) { await sleep(180); if (g !== gen) return false; n = Math.min(BUDGET - 900, n + 1500); tokens(n); }
        await sleep(400); if (g !== gen) return false;
        log.add('Root cause: peer state read before link-up event is processed. Cited ha_state.c:412–431 at 7f3c2a1.', 'ok');
        log.add('Citations verified: file ✓ line range ✓ revision ✓. Handing off to Patch.', 'ok');
        return true;
      },
      async function (g) {
        log.add('Patch: +6 −2 in ha_state.c, at the cited lines only.');
        await sleep(500); return g === gen;
      },
      async function (g) {
        log.add('Incremental build started.');
        await sleep(1100); if (g !== gen) return false;
        log.add('Build passed. Image staged for tests.', 'ok');
        return true;
      },
      async function (g) {
        log.add('Running 48 targeted HA regression tests.');
        await sleep(900); if (g !== gen) return false;
        log.add('48 passed, 0 failed.', 'ok');
        return true;
      },
      async function (g) {
        log.add('Automated review: 0 blocking issues, 1 suggestion applied.');
        await sleep(500); return g === gen;
      }
    ];

    async function from(i) {
      var g = gen;
      buttons('running');
      for (; i < STAGES.length; i++) {
        set(i, 'run');
        var ok = await STAGES[i](g);
        if (g !== gen) return;
        if (!ok) return;
        set(i, 'done');
        run.checkpoint = i; run.next = i + 1;
        log.add('Checkpoint saved after ' + NAMES[i] + '.', '');
        await sleep(220); if (g !== gen) return;
      }
      set(7, 'wait');
      log.add('Change ready. Waiting for an engineer to approve the submission.', 'info');
      buttons('approval');
    }

    btn.run.addEventListener('click', function () {
      gen++;
      items.forEach(function (_, i) { set(i, ''); });
      tokens(0); log.reset();
      run = { id: 'BUG-' + (4000 + Math.floor(Math.random() * 5999)), next: 0, checkpoint: -1, retries: 0, resumes: 0 };
      log.add('New run for ' + run.id + '.', 'info');
      from(0);
    });
    btn.interrupt.addEventListener('click', function () {
      if (!run) return;
      gen++;
      var i = run.next;
      set(i, 'fail');
      log.add('Process killed during ' + NAMES[i] + '. Last checkpoint: ' + (run.checkpoint >= 0 ? NAMES[run.checkpoint] : 'none') + '.', 'bad');
      buttons('interrupted');
    });
    btn.resume.addEventListener('click', function () {
      if (!run) return;
      gen++; run.resumes++;
      set(run.next, '');
      log.add('Resumed. Restored state and evidence from checkpoint "' + (run.checkpoint >= 0 ? NAMES[run.checkpoint] : 'start') + '". Skipping ' + (run.checkpoint + 1) + ' finished stage' + (run.checkpoint === 0 ? '' : 's') + '.', 'ok');
      from(run.next);
    });
    btn.approve.addEventListener('click', function () {
      set(7, 'done');
      log.add('Engineer approved. Submitted ' + run.id + '.', 'ok');
      log.add('Done: 8 stages, ' + run.retries + ' diagnosis retry, ' + run.resumes + ' resume' + (run.resumes === 1 ? '' : 's') + '.', 'ok');
      buttons('done');
      btn.run.textContent = 'Run another bug';
    });

    tokens(0);
    buttons('idle');
    log.add('Press "Run a bug" to send a synthetic defect through the workflow.', '');
  })();
})();
