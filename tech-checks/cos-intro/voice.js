/* COS opening intro voice (James, 17 Dec 2026): a robotic "Vision" spoken as the VISION title locks in.
   Self-contained, isolated from intro.js. Browsers block sound until the user interacts, so if audio is
   still locked when the title reveals, the voice fires on the first tap instead. Never runs in a frame or
   under test automation, and stays silent for prefers-reduced-motion. Adds no DOM and cannot break the intro. */
(function () {
  'use strict';
  try { if (window.top !== window.self) return; } catch (e) { return; }
  if (navigator.webdriver) return;
  try { if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (e) {}

  var ctx = null, spoken = false, pending = false;

  function ac() {
    try { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
    return ctx;
  }
  function unlock() {
    var c = ac();
    if (c && c.state === 'suspended') { c.resume().catch(function () {}); }
    if (pending) { pending = false; say(); }
  }

  /* A short robotic power-up: two detuned saws sweeping up, tremolo-gated so it reads as a machine. */
  function powerUp(c) {
    var t = c.currentTime;
    var out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.22, t + 0.08);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    out.connect(c.destination);

    var gate = c.createGain();            // tremolo gate driven by a square LFO = robotic chop
    gate.gain.value = 0.55;
    gate.connect(out);
    var lfo = c.createOscillator();
    lfo.type = 'square'; lfo.frequency.value = 42;
    var lfoGain = c.createGain(); lfoGain.gain.value = 0.45;
    lfo.connect(lfoGain); lfoGain.connect(gate.gain);
    lfo.start(t); lfo.stop(t + 0.95);

    [220, 330].forEach(function (f, i) {
      var o = c.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = i ? 7 : -7;
      o.frequency.setValueAtTime(f * 0.5, t);
      o.frequency.exponentialRampToValueAtTime(f * 2, t + 0.5);
      var g = c.createGain(); g.gain.value = 0.5;
      o.connect(g); g.connect(gate);
      o.start(t); o.stop(t + 0.95);
    });
  }

  function pickVoice() {
    var ss = window.speechSynthesis;
    var vs = (ss && ss.getVoices && ss.getVoices()) || [];
    return vs.filter(function (v) { return /^en\b|^en[-_]/i.test(v.lang || ''); })
      .sort(function (a, b) { return score(b) - score(a); })[0] || null;
  }
  function score(v) {
    var n = (v.name || '').toLowerCase(), s = 0;
    if (/zarvox|trinoids|robot/.test(n)) s += 5;      // overtly robotic voices where present
    if (/male|david|daniel|fred|ralph|arthur/.test(n)) s += 2;
    if (/google|microsoft/.test(n)) s += 1;
    return s;
  }

  function say() {
    if (spoken) return;
    var c = ac();
    if (c && c.state === 'suspended') { pending = true; return; } // still blocked: wait for a tap
    spoken = true;
    try { if (c) powerUp(c); } catch (e) {}
    try {
      var ss = window.speechSynthesis;
      if (!ss) return;
      setTimeout(function () {
        var u = new SpeechSynthesisUtterance('Vision');
        u.rate = 0.78; u.pitch = 0.2; u.volume = 1;
        var v = pickVoice(); if (v) u.voice = v;
        try { ss.cancel(); } catch (e) {}
        ss.speak(u);
      }, 300);
    } catch (e) {}
  }

  function watch() {
    var el = document.getElementById('cos-splash');
    if (!el) { return void setTimeout(watch, 120); }
    ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
      document.addEventListener(ev, unlock, { passive: true });
    });
    try { if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = function () {}; } catch (e) {}
    var mo = new MutationObserver(function () { if (el.classList.contains('titled')) say(); });
    mo.observe(el, { attributes: true, attributeFilter: ['class'] });
    if (el.classList.contains('titled')) say();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
  else watch();
})();
