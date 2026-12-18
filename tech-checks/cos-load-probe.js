/* COS load probe (James, 18 Dec 2026). His phone's own Load timing readout showed an open taking 14 s, 6.75 s of it
   on this Tech Check page before the COS screen even existed, and nothing could say whether that was the phone working
   or the files arriving. This notes every stretch where the page kept the device too busy to run a 50 ms timer on
   time, for the first 40 s. More > Load timing reads the list (window.__cosHostBusy: [started at, ran late by], in
   milliseconds since the page started). It reads nothing else, sends nothing, adds nothing to the page, and never
   runs in a frame. */
(function () {
  'use strict';
  if (window.top !== window || !window.performance) return;
  var busy = [], last = performance.now(), ticks = 0;
  window.__cosHostBusy = busy;
  var timer = setInterval(function () {
    var now = performance.now(), late = now - last - 50;
    if (!document.hidden && late > 100 && busy.length < 80) busy.push([Math.round(last + 50), Math.round(late)]);
    last = now;
    if (++ticks > 800) clearInterval(timer);
  }, 50);
})();
