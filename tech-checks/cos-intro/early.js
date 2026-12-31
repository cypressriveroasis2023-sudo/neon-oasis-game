/* COS opening intro, first paint (James, 29 Dec 2026: "Fix the flash"). Runs in <head> before anything is drawn and keeps
   the page black until intro.js has put the robot intro up, so the older navy "COS / Signing in" screen never flashes first.
   Same skip rules as intro.js (frames, automation). intro.js lifts the hold right after it adds #cos-splash; if intro.js does
   not run at all, the hold lifts when the page is parsed (or after 4 s), so the older screen still shows as the fallback. */
(function(){
  if (window.top !== window || navigator.webdriver) return;
  var root = document.documentElement, st = document.createElement('style');
  st.id = 'cos-intro-pre';
  st.textContent = 'html.cos-intro-pre,html.cos-intro-pre body{background:#000!important}html.cos-intro-pre body{visibility:hidden!important}';
  document.head.appendChild(st);
  root.classList.add('cos-intro-pre');
  // Start the robot pictures now, so the intro has them when it lights up (29 Dec: 'a lil faster').
  var base = (document.currentScript && document.currentScript.src || './cos-intro/early.js').replace(/[^/]*$/, '');
  ['robot.jpg','eye.jpg','eyeR.jpg'].forEach(function(f){ var i = new Image(); i.decoding = 'async'; i.src = base + f; });
  function lift(){ root.classList.remove('cos-intro-pre'); }
  document.addEventListener('DOMContentLoaded', lift);
  setTimeout(lift, 4000);
})();
