/* COS opening intro (James, 17 Dec 2026): Vision, the COS robot, fades in, a red target locks on his left eye, the camera
   pushes into it and it settles into the COS eye above "COS", which then looks around while COS loads. The bar follows the
   real steps: sign-in, then the board's own data-cos-board (loading / cameras / official), the same signal
   cos-launch-hold.js waits on. The full intro plays once a day on a device (localStorage cosIntroFull-<date>); other opens
   get the short one. Tap anywhere skips. It never takes clicks (pointer-events:none), never shows in a frame or under
   automation, gives up after 14 s, and leaves the sign-in screen as soon as the logo is up. Pictures: ./cos-intro/. */
(function(){
  if (window.top !== window || navigator.webdriver || !document.body) return;
  var me = document.currentScript, BASE = me ? me.src.replace(/[^/]*$/, '') : './cos-intro/';
  var st = document.createElement('style'); st.textContent = "\n:root{--navy:#0a1b33;--navy2:#12284a;--red:#e3262d;--amber:#f2a516}\n#cos-splash{position:fixed;inset:0;z-index:1000000;pointer-events:none;font-family:system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;color:#fff;background:#000;overflow:hidden;cursor:pointer;transition:opacity .5s ease}\n#cos-splash.out{opacity:0;pointer-events:none}\n#cs-cam{position:absolute;inset:0;will-change:transform;transform-origin:0 0;background:#000;transition:opacity .45s ease}\n#cs-cam.gone{opacity:0;transition:opacity .6s ease}\n#cs-dark{position:absolute;inset:0;opacity:0;pointer-events:none;will-change:background,opacity}\n#cs-face{position:absolute;left:0;top:11%;width:100%;height:78%;object-fit:fill;-webkit-mask:radial-gradient(ellipse 50% 50% at 50% 46%,#000 62%,rgba(0,0,0,.6) 80%,transparent 100%);mask:radial-gradient(ellipse 50% 50% at 50% 46%,#000 62%,rgba(0,0,0,.6) 80%,transparent 100%);filter:brightness(0) contrast(1.15) blur(6px);transition:filter 2.6s cubic-bezier(.3,.6,.3,1)}\n#cos-splash.lit #cs-face{filter:brightness(1) contrast(1.05) blur(0)}\n#cs-rev{position:absolute;inset:0;transform:scale(1.14);transition:transform 3.4s cubic-bezier(.2,.6,.2,1)}\n#cos-splash.lit #cs-rev{transform:scale(1)}\n#cs-sweep{position:absolute;inset:-20%;pointer-events:none;mix-blend-mode:overlay;opacity:0;background:linear-gradient(105deg,transparent 40%,rgba(160,190,255,.0) 44%,rgba(200,220,255,.75) 50%,rgba(160,190,255,0) 56%,transparent 60%);transform:translateX(-70%)}\n#cos-splash.sweep #cs-sweep{opacity:1;transform:translateX(70%);transition:transform 1.6s cubic-bezier(.4,0,.2,1)}\n#cs-scan{position:absolute;left:0;right:0;height:2px;top:-4px;background:rgba(227,38,45,.8);box-shadow:0 0 14px #e3262d;opacity:0;pointer-events:none}\n#cos-splash.scan #cs-scan{animation:csscan 1.4s ease-in-out forwards}\n@keyframes csscan{0%{top:0;opacity:0}15%{opacity:.9}100%{top:100%;opacity:0}}\n@media (max-aspect-ratio:4/5){#cs-title{bottom:24%!important}}\n#cs-title{position:absolute;left:0;right:0;bottom:12%;text-align:center;pointer-events:none;opacity:0;transform:translateY(12px);transition:opacity .8s ease,transform 1.2s cubic-bezier(.2,.7,.2,1)}\n#cos-splash.titled #cs-title{opacity:1;transform:none}\n#cos-splash.untitled #cs-title{opacity:0;transform:translateY(-6px);transition:opacity .5s}\n#cs-name{font-weight:700;font-size:clamp(34px,8vw,92px);letter-spacing:.42em;padding-left:.42em;color:#fff;text-shadow:0 0 24px rgba(227,38,45,.55),0 2px 0 #000}\n#cs-by{margin-top:6px;font:clamp(10px,1.4vw,13px)/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.45em;padding-left:.45em;color:#ff5a5f}\n#cs-ret{position:absolute;pointer-events:none;opacity:0;border:0}\n#cs-ret i{position:absolute;width:22%;height:22%;border:2px solid #e3262d;box-shadow:0 0 8px rgba(227,38,45,.8)}\n#cs-ret i:nth-child(1){left:0;top:0;border-right:0;border-bottom:0}#cs-ret i:nth-child(2){right:0;top:0;border-left:0;border-bottom:0}\n#cs-ret i:nth-child(3){left:0;bottom:0;border-right:0;border-top:0}#cs-ret i:nth-child(4){right:0;bottom:0;border-left:0;border-top:0}\n#cs-ret b{position:absolute;left:0;right:0;top:calc(100% + 8px);text-align:center;font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.3em;color:#ff5a5f;white-space:nowrap}\n.cs-glow{position:absolute;border-radius:50%;pointer-events:none;opacity:0;mix-blend-mode:screen;\n background:radial-gradient(circle,rgba(0,0,0,0) 0,rgba(0,0,0,0) 13%,rgba(255,70,70,.85) 16%,rgba(227,38,45,.45) 25%,rgba(227,38,45,.12) 48%,rgba(227,38,45,0) 70%)}\n.cs-glow.flick{animation:csflick .85s steps(1) forwards}\n.cs-glow.on{opacity:.55;animation:cspulse 2.2s ease-in-out infinite}\n@keyframes csflick{0%{opacity:1}12%{opacity:0}22%{opacity:1}30%{opacity:.15}42%{opacity:1}100%{opacity:.9}}\n@keyframes cspulse{0%,100%{opacity:.35}50%{opacity:.7}}\n#cs-vig{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 45%,rgba(0,0,0,.75) 100%)}\n#cs-flash{position:absolute;inset:0;background:var(--red);opacity:0;pointer-events:none}\n#cs-logo{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;opacity:0}\n#cs-logo.show{opacity:1}\n#cs-mark{opacity:0;transition:opacity .6s ease}\n#cs-logo.show #cs-mark{opacity:1}\n#cs-mark{position:relative;width:min(44vw,36vh,300px);aspect-ratio:1;transition:opacity .6s ease}\n#cs-mark>div{position:absolute;border-radius:50%;background-repeat:no-repeat}\n#cs-lens{inset:5%;-webkit-mask:radial-gradient(circle,#000 58%,transparent 72%);mask:radial-gradient(circle,#000 58%,transparent 72%)}\n#cs-blk{inset:22%;background:radial-gradient(circle,#000 55%,#05070b 75%,rgba(0,0,0,0) 100%)}\n#cs-sock{left:22%;top:22%;width:56%;height:56%;overflow:hidden;perspective:calc(var(--u,2px)*70);background:#000}\n#cs-ball{position:absolute;inset:0;transform-style:preserve-3d;transform-origin:50% 50% calc(var(--u,2px)*-38);will-change:transform}\n#cs-iris{position:absolute;border-radius:50%;background-repeat:no-repeat;left:10.714%;top:10.714%;width:78.571%;height:78.571%;-webkit-mask:radial-gradient(circle,#000 78%,transparent 100%);mask:radial-gradient(circle,#000 78%,transparent 100%);will-change:transform;backface-visibility:hidden}\n#cs-cor{position:absolute;left:30%;top:24%;width:16%;height:10%;border-radius:50%;background:radial-gradient(ellipse,rgba(255,255,255,.4),rgba(255,255,255,0) 70%);transform:translateZ(calc(var(--u,2px)*4)) rotate(-30deg)}\n#cs-vig2{position:absolute;inset:0;border-radius:50%;pointer-events:none;background:radial-gradient(circle at 50% 42%,rgba(0,0,0,0) 40%,rgba(0,0,0,.5) 66%,#000 92%);box-shadow:inset 0 0 calc(var(--u,2px)*3) calc(var(--u,2px)*1.5) #000}\n#cs-hex{position:absolute;left:50%;top:50%;width:29.9%;height:27.5%;transform:translate(-50%,-50%) translateZ(calc(var(--u,2px)*-5)) scale(1.12);background:#000;clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%);box-shadow:none}\n.cs-ehd{position:absolute;pointer-events:none;-webkit-mask:radial-gradient(circle,#000 60%,transparent 71%);mask:radial-gradient(circle,#000 60%,transparent 71%);filter:brightness(0);transition:filter 2.6s cubic-bezier(.3,.6,.3,1)}\n#cos-splash.lit .cs-ehd{filter:brightness(1)}\n.cs-hx{position:absolute;background:#000;clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%);pointer-events:none}\n#cs-shine{left:24%;top:20%;width:14%;height:9%;background:radial-gradient(ellipse,rgba(255,255,255,.55),rgba(255,255,255,0) 70%);transform:rotate(-30deg)}\n#cs-ringsvg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}\n#cs-bez{transform-origin:50px 50px;opacity:0;transform:rotate(-100deg) scale(1.25)}\n#cs-logo.show #cs-bez{opacity:1;transform:none;transition:opacity .5s .15s,transform 1.1s .15s cubic-bezier(.2,.9,.25,1.05)}\n#cs-arcs{transform-origin:50px 50px;animation:csspin 16s linear infinite}\n#cs-outer{transform-origin:50px 50px;animation:csspin 40s linear infinite reverse}\n@keyframes csspin{to{transform:rotate(360deg)}}\n#cs-led{animation:csled 1.6s ease-in-out infinite}\n@keyframes csled{50%{opacity:.25}}\n\n#cs-wm{margin-top:18px;font-weight:600;font-size:min(9vw,9vh,52px);letter-spacing:.6em;padding-left:.6em;opacity:0;transition:opacity .7s .4s,letter-spacing .9s .4s ease-out}\n#cs-tg{font-size:min(2.6vw,12px);font-size:clamp(10px,1.6vh,13px);letter-spacing:.3em;padding-left:.3em;color:#9fb3cc;opacity:0;transition:opacity .6s .75s}\n#cs-logo.show #cs-wm{opacity:1;letter-spacing:.35em}\n#cs-logo.show #cs-tg{opacity:1}\n#cs-load{width:min(70vw,360px);margin-top:30px;opacity:0;transition:opacity .4s .8s}\n#cs-row{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;font:11px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.2em;color:#ff5a5f}\n#cs-pct{color:#fff;font-size:13px;letter-spacing:.05em}\n#cs-logo.show #cs-load{opacity:1}\n#cs-bar{position:relative;height:5px;background:#1a0b10;border:1px solid rgba(227,38,45,.45);border-radius:4px;overflow:hidden;box-shadow:0 0 12px rgba(227,38,45,.25)}\n#cs-bar i{position:relative;display:block;height:100%;width:0;background:linear-gradient(90deg,#8e0f15,#e3262d 70%,#ff6b6f);box-shadow:0 0 10px #e3262d;transition:width .5s cubic-bezier(.3,.7,.3,1),background .3s;overflow:hidden}\n#cs-bar i::after{content:\"\";position:absolute;top:0;bottom:0;width:40%;left:-40%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);animation:csshine 1.1s linear infinite}\n@keyframes csshine{to{left:110%}}\n#cs-st{margin-top:12px;min-height:18px;font:13px/1.35 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#f1f4f8;text-align:center;letter-spacing:.06em}\n#cs-st::after{content:\"\\2588\";color:#e3262d;margin-left:3px;animation:csblink .8s steps(1) infinite}\n@keyframes csblink{50%{opacity:0}}\n#cs-sub{margin-top:4px;min-height:14px;font:11px/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#7f93ad;text-align:center;letter-spacing:.12em}\n#cos-splash.warn #cs-bar i{background:var(--amber);box-shadow:0 0 10px var(--amber)}\n#cos-splash.warn #cs-st{color:var(--amber)}\n#cs-skip{position:absolute;right:16px;bottom:calc(14px + env(safe-area-inset-bottom));font-size:11px;letter-spacing:.15em;color:rgba(255,255,255,.35)}\n@media (prefers-reduced-motion:reduce){#cs-face,#cs-logo,#cs-bez,#cs-wm,#cs-tg,#cs-load{transition:none!important}}\n"; document.head.appendChild(st);
  var wrap = document.createElement('div'); wrap.innerHTML = "<div id=\"cos-splash\" role=\"img\" aria-label=\"COS, Cameras Onsite, loading\">\n  <div id=\"cs-cam\">\n    <div id=\"cs-rev\">\n    <img id=\"cs-face\" alt=\"\">\n    <img id=\"cs-eyehd\" class=\"cs-ehd\" data-src=\"eye.jpg\" alt=\"\">\n    <img id=\"cs-eyehr\" class=\"cs-ehd\" data-src=\"eyeR.jpg\" alt=\"\">\n    <div class=\"cs-glow\" id=\"cs-gl\"></div>\n    <div class=\"cs-glow\" id=\"cs-gr\"></div>\n    <div class=\"cs-hx\" id=\"cs-hl\"></div>\n    <div class=\"cs-hx\" id=\"cs-hr\"></div>\n    </div>\n    <div id=\"cs-sweep\"></div>\n    <div id=\"cs-ret\"><i></i><i></i><i></i><i></i><b>TARGET LOCK</b></div>\n  </div>\n  <div id=\"cs-dark\"></div>\n  <div id=\"cs-scan\"></div>\n  <div id=\"cs-title\"><div id=\"cs-name\">VISION</div><div id=\"cs-by\">COS SENTINEL &middot; CAMERAS ONSITE</div></div>\n  <div id=\"cs-flash\"></div>\n  <div id=\"cs-logo\">\n    <div id=\"cs-mark\" aria-hidden=\"true\">\n      <div id=\"cs-lens\"></div>\n      <div id=\"cs-blk\"></div>\n      <div id=\"cs-sock\"><div id=\"cs-ball\"><div id=\"cs-iris\"></div><span id=\"cs-hex\"></span><i id=\"cs-cor\"></i></div><i id=\"cs-vig2\"></i></div>\n      <div id=\"cs-shine\"></div>\n      <svg id=\"cs-ringsvg\" viewBox=\"0 0 100 100\" aria-hidden=\"true\">\n        <defs>\n          <linearGradient id=\"cs-metal\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#6d8fbf\"/><stop offset=\".3\" stop-color=\"#1b3a66\"/><stop offset=\".55\" stop-color=\"#0a1b33\"/><stop offset=\".8\" stop-color=\"#2c4f80\"/><stop offset=\"1\" stop-color=\"#0d213d\"/></linearGradient>\n          <linearGradient id=\"cs-steel\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#c9d6e6\"/><stop offset=\".5\" stop-color=\"#4a5e78\"/><stop offset=\"1\" stop-color=\"#9fb3cc\"/></linearGradient>\n          <filter id=\"cs-rg\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\"><feGaussianBlur stdDeviation=\".8\" result=\"b\"/><feMerge><feMergeNode in=\"b\"/><feMergeNode in=\"SourceGraphic\"/></feMerge></filter>\n        </defs>\n        <g id=\"cs-bez\">\n          <circle cx=\"50\" cy=\"50\" r=\"40.6\" fill=\"none\" stroke=\"url(#cs-metal)\" stroke-width=\"13\"/>\n          <circle cx=\"50\" cy=\"50\" r=\"34.2\" fill=\"none\" stroke=\"#000\" stroke-width=\"1.4\"/>\n          <circle cx=\"50\" cy=\"50\" r=\"35.2\" fill=\"none\" stroke=\"#8aa7cf\" stroke-width=\".35\" opacity=\".7\"/>\n          <circle cx=\"50\" cy=\"50\" r=\"47.2\" fill=\"none\" stroke=\"url(#cs-steel)\" stroke-width=\".9\"/>\n          <g id=\"cs-outer\"><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(0 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(10 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(20 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(30 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(40 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(50 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(60 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(70 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(80 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(90 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(100 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(110 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(120 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(130 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(140 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(150 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(160 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(170 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(180 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(190 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(200 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(210 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(220 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(230 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(240 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(250 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(260 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(270 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(280 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(290 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(300 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(310 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(320 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"2.6\" fill=\"#8aa7cf\" transform=\"rotate(330 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(340 50 50)\"/><rect x=\"49.6\" y=\"2.6\" width=\".8\" height=\"1.6\" fill=\"#3a5d8f\" transform=\"rotate(350 50 50)\"/></g>\n          <circle cx=\"50\" cy=\"50\" r=\"40.6\" fill=\"none\" stroke=\"#06111f\" stroke-width=\"3.2\"/>\n          <g id=\"cs-arcs\" filter=\"url(#cs-rg)\">\n            <circle cx=\"50\" cy=\"50\" r=\"40.6\" fill=\"none\" stroke=\"#e3262d\" stroke-width=\"1.8\" stroke-dasharray=\"14 28.5\" stroke-linecap=\"round\"/>\n          </g>\n          <g transform=\"rotate(45 50 50)\"><polygon points=\"50,7.4 51.6,8.3 51.6,10.1 50,11 48.4,10.1 48.4,8.3\" fill=\"#1f3a63\" stroke=\"#9fb3cc\" stroke-width=\".35\"/><circle cx=\"50\" cy=\"9.2\" r=\".45\" fill=\"#05070b\"/></g><g transform=\"rotate(135 50 50)\"><polygon points=\"50,7.4 51.6,8.3 51.6,10.1 50,11 48.4,10.1 48.4,8.3\" fill=\"#1f3a63\" stroke=\"#9fb3cc\" stroke-width=\".35\"/><circle cx=\"50\" cy=\"9.2\" r=\".45\" fill=\"#05070b\"/></g><g transform=\"rotate(225 50 50)\"><polygon points=\"50,7.4 51.6,8.3 51.6,10.1 50,11 48.4,10.1 48.4,8.3\" fill=\"#1f3a63\" stroke=\"#9fb3cc\" stroke-width=\".35\"/><circle cx=\"50\" cy=\"9.2\" r=\".45\" fill=\"#05070b\"/></g><g transform=\"rotate(315 50 50)\"><polygon points=\"50,7.4 51.6,8.3 51.6,10.1 50,11 48.4,10.1 48.4,8.3\" fill=\"#1f3a63\" stroke=\"#9fb3cc\" stroke-width=\".35\"/><circle cx=\"50\" cy=\"9.2\" r=\".45\" fill=\"#05070b\"/></g>\n          <path d=\"M44 2.2 L56 2.2 L54.5 5.2 L45.5 5.2 Z\" fill=\"#12284a\" stroke=\"#8aa7cf\" stroke-width=\".35\"/>\n          <circle id=\"cs-led\" cx=\"50\" cy=\"3.7\" r=\".9\" fill=\"#ff3b41\"/>\n        </g>\n      </svg>\n    </div>\n    <div id=\"cs-wm\">COS</div>\n    <div id=\"cs-tg\">CAMERAS ONSITE</div>\n    <div id=\"cs-load\"><div id=\"cs-row\"><span id=\"cs-lbl\">SYSTEM BOOT</span><span id=\"cs-pct\">0%</span></div><div id=\"cs-bar\"><i></i></div><div id=\"cs-st\"></div><div id=\"cs-sub\"></div></div>\n  </div>\n  <div id=\"cs-skip\">TAP TO SKIP</div>\n</div>"; var el = wrap.firstElementChild;
  Array.prototype.forEach.call(el.querySelectorAll('[data-src]'), function(i){ i.src = BASE + i.getAttribute('data-src'); });
  document.body.appendChild(el);
const COSSplash = (() => {
    const $ = id => document.getElementById(id);
    const root = $('cos-splash'), cam = $('cs-cam'), face = $('cs-face'),
          gl = $('cs-gl'), gr = $('cs-gr'), logo = $('cs-logo'), flash = $('cs-flash'),
          bar = document.querySelector('#cs-bar i'), st = $('cs-st'), sub = $('cs-sub'), pctEl = $('cs-pct'), lbl = $('cs-lbl'), dark = $('cs-dark'), mark = $('cs-mark'), ret = $('cs-ret'), lens = $('cs-lens'), iris = $('cs-iris'), ball = $('cs-ball');
    let typeT = null, pctNow = 0, pctT = null;
    function typeOut(text) { clearInterval(typeT); let i = 0; st.textContent = ''; typeT = setInterval(() => { st.textContent = text.slice(0, ++i); if (i >= text.length) clearInterval(typeT); }, 22); }
    function countTo(v) { clearInterval(pctT); pctT = setInterval(() => { if (pctNow === v) return clearInterval(pctT); pctNow += pctNow < v ? 1 : -1; pctEl.textContent = pctNow + '%'; }, 12); }
    let cfg = { img: BASE + 'robot.jpg', eyeL: [392.5 / 1254, 562.5 / 1254], eyeR: [872 / 1254, 563 / 1254], zoomEye: 'L', eyeSize: 72 / 1254 };
    let timers = [], introDone = false, finished = false, pendingDone = false, anim = null;
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    let raf = 0;
    const clear = () => { timers.forEach(clearTimeout); timers = []; if (anim) anim.cancel(); cancelAnimationFrame(raf); };
  
    function eyePx(e) {
      const W = root.clientWidth, H = root.clientHeight, bt = H * 0.11, bh = H * 0.78;
      const w = face.naturalWidth || 1, h = face.naturalHeight || 1;
      const s = Math.min(W / w, bh / h), dw = w * s, dh = h * s;
      return { x: (W - dw) / 2 + e[0] * dw, y: bt + (bh - dh) / 2 + e[1] * dh, d: cfg.eyeSize * dw };
    }
    function fitMode() { return root.clientWidth / root.clientHeight < 0.8 ? 'contain' : 'cover'; }
    function placeGlows() {
      { const W = root.clientWidth, H = root.clientHeight, bh = H * 0.78, w = face.naturalWidth || 1, h = face.naturalHeight || 1, k = Math.min(W / w, bh / h), dw = w * k, dh = h * k;
        Object.assign(face.style, { left: ((W - dw) / 2) + 'px', top: (H * 0.11 + (bh - dh) / 2) + 'px', width: dw + 'px', height: dh + 'px' }); }
      [[gl, cfg.eyeL], [gr, cfg.eyeR]].forEach(([el, e]) => {
        const p = eyePx(e), r = p.d * 2.2;
        Object.assign(el.style, { width: r + 'px', height: r + 'px', left: (p.x - r / 2) + 'px', top: (p.y - r / 2) + 'px' });
      });
      [['cs-eyehd', cfg.eyeL], ['cs-eyehr', cfg.eyeR]].forEach(([id, e]) => { const p = eyePx(e), sz = p.d * (340 / 72), hd = $(id); Object.assign(hd.style, { width: sz + 'px', height: sz + 'px', left: (p.x - sz / 2) + 'px', top: (p.y - sz / 2) + 'px', display: cfg.img === BASE + 'robot.jpg' ? '' : 'none' }); });
      [['cs-hl', cfg.eyeL], ['cs-hr', cfg.eyeR]].forEach(([id, e]) => {
        const p = eyePx(e), w = p.d * 0.78, h = p.d * 0.71;
        Object.assign($(id).style, { width: w + 'px', height: h + 'px', left: (p.x - w / 2) + 'px', top: (p.y - h / 2) + 'px' });
      });
    }
    function buildMark() {
      const W = mark.clientWidth, hd = cfg.img === BASE + 'robot.jpg';
      mark.style.setProperty('--u', (W / 100) + 'px');
      if (hd) {
        const k = (W * 0.22) / 72, bw = 340 * k;
        [[lens, 0.45], [iris, 0.22]].forEach(([el, r]) => {
          el.style.backgroundImage = 'url("' + BASE + 'eye.jpg")';
          el.style.backgroundSize = bw + 'px ' + bw + 'px';
          el.style.backgroundPosition = (W * r - bw / 2) + 'px ' + (W * r - bw / 2) + 'px';
        });
        return;
      }
      const w = face.naturalWidth || 1, e = cfg.zoomEye === 'L' ? cfg.eyeL : cfg.eyeR;
      const k = (W * 0.22) / (cfg.eyeSize * w), bw = w * k, ex = e[0] * w * k, ey = e[1] * face.naturalHeight * k;
      [[lens, 0.45], [iris, 0.22]].forEach(([el, r]) => {
        el.style.backgroundImage = 'url("' + face.src + '")';
        el.style.backgroundSize = bw + 'px auto';
        el.style.backgroundPosition = (W * r - ex) + 'px ' + (W * r - ey) + 'px';
      });
    }
    let lookT = 0, lookOn = false, cur = { x: 0, y: 0, s: 1 };
    const xf = (x, y, s) => 'rotateX(' + (-y) + 'deg) rotateY(' + x + 'deg) scale(' + s + ')';
    function moveIris(t, dur, ease) {
      ball.animate([{ transform: xf(cur.x, cur.y, cur.s) }, { transform: xf(t.x, t.y, t.s) }], { duration: dur, easing: ease, fill: 'forwards' });
      cur = t;
    }
    function look() {
      if (!lookOn) return;
      let t;
      if (Math.random() < 0.28) t = { x: 0, y: 0, s: 1 };
      else { const ang = Math.random() * Math.PI * 2, mag = 7 + Math.random() * 11; t = { x: Math.cos(ang) * mag, y: Math.sin(ang) * mag * 0.7, s: 1 }; }
      if (Math.random() < 0.15) t.s = 0.93 + Math.random() * 0.03;
      const dur = 80 + Math.hypot(t.x - cur.x, t.y - cur.y) * 6;
      moveIris(t, dur, 'cubic-bezier(.15,.9,.3,1)');
      const hold = 450 + Math.random() * 1400;
      lookT = setTimeout(() => {
        if (!lookOn) return;
        moveIris({ x: cur.x + (Math.random() - .5) * 1.2, y: cur.y + (Math.random() - .5) * 1.2, s: 1 }, Math.max(200, hold - 250), 'ease-in-out');
        lookT = setTimeout(look, Math.max(220, hold - 220));
      }, dur + 30);
    }
    function startLook() { lookOn = true; clearTimeout(lookT); lookT = setTimeout(look, 350); }
    function stopLook() { lookOn = false; clearTimeout(lookT); ball.getAnimations().forEach(a => a.cancel()); cur = { x: 0, y: 0, s: 1 }; }
    function todayKey() { const d = new Date(); return 'cosSplashFull-' + d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
    function fullDue() { try { return !localStorage.getItem(todayKey()); } catch (e) { return true; } }
    function markFull() { try { localStorage.setItem(todayKey(), '1'); } catch (e) {} }
  
    function reset() {
      clear(); introDone = false; finished = false; pendingDone = false;
      root.className = ''; logo.className = ''; ret.style.opacity = 0; stopLook(); cam.style.transform = ''; cam.className = ''; dark.style.opacity = 0; clearInterval(typeT); clearInterval(pctT); pctNow = 0; pctEl.textContent = '0%'; sub.textContent = ''; lbl.textContent = 'SYSTEM BOOT';
      [gl, gr].forEach(g => g.className = 'cs-glow'); flash.style.opacity = 0;
      bar.style.width = '0'; st.textContent = '';
    }
    function showLogo() {
      logo.className = 'show'; later(() => { logo.classList.add('look'); startLook(); }, 700);
      later(() => { introDone = true; if (pendingDone) finish(); }, 900);
    }
    function full() {
      root.className = '';
      later(() => { gl.className = gr.className = 'cs-glow flick'; }, 200);
      later(() => { root.classList.add('lit'); gl.className = gr.className = 'cs-glow on'; }, 900);
      later(() => root.classList.add('scan'), 1100);
      later(() => root.classList.add('sweep'), 2000);
      later(() => root.classList.add('titled'), 2300);
      later(() => {
        const p = eyePx(cfg.zoomEye === 'L' ? cfg.eyeL : cfg.eyeR), big = p.d * 6, sm = p.d * 2.8;
        Object.assign(ret.style, { left: (p.x - big / 2) + 'px', top: (p.y - big / 2) + 'px', width: big + 'px', height: big + 'px' });
        ret.animate([
          { opacity: 0, left: (p.x - big / 2) + 'px', top: (p.y - big / 2) + 'px', width: big + 'px', height: big + 'px' },
          { opacity: 1, left: (p.x - sm / 2) + 'px', top: (p.y - sm / 2) + 'px', width: sm + 'px', height: sm + 'px', offset: .7 },
          { opacity: 1, left: (p.x - sm / 2) + 'px', top: (p.y - sm / 2) + 'px', width: sm + 'px', height: sm + 'px' }
        ], { duration: 1100, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' });
      }, 3700);
      later(() => { root.classList.add('untitled'); }, 4300);
      later(() => {
        ret.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, fill: 'forwards' });
        const p = eyePx(cfg.zoomEye === 'L' ? cfg.eyeL : cfg.eyeR);
        const mr = mark.getBoundingClientRect(), rr = root.getBoundingClientRect();
        const W = rr.width, H = rr.height;
        const A = { x: p.x, y: p.y, r: p.d };
        const B = { x: W / 2, y: H / 2, r: Math.max(Math.min(W, H) * 0.2, p.d * 2.2) };
        const C = { x: mr.left - rr.left + mr.width / 2, y: mr.top - rr.top + mr.height / 2, r: mr.width * 0.22 };
        const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const sm = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
        const lerp = (a, b, t) => a + (b - a) * t;
        const T1 = 1900, T2 = 0, t0 = performance.now();
        const frame = now => {
          const el = now - t0; let x, y, r, fade;
          const e = ease(Math.min(1, el / T1)); x = lerp(A.x, C.x, e); y = lerp(A.y, C.y, e); r = A.r * Math.pow(C.r / A.r, e); fade = sm(.1, .8, el / T1);
          const sc = r / p.d;
          cam.style.transform = 'translate(' + (x - sc * p.x) + 'px,' + (y - sc * p.y) + 'px) scale(' + sc + ')';
          dark.style.background = 'radial-gradient(circle at ' + x + 'px ' + y + 'px, rgba(0,0,0,0) ' + (r * 1.7) + 'px, #000 ' + (r * 2.3) + 'px)';
          dark.style.opacity = fade;
          if (el < T1 + T2) raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
      }, 4900);
      later(() => { logo.className = 'show'; cam.className = 'gone'; }, 7150);
      later(() => { logo.classList.add('look'); startLook(); }, 7700);
      later(() => { introDone = true; markFull(); if (pendingDone) finish(); }, 8000);
    }
    function short() {
      cam.className = 'gone';
      gl.className = gr.className = 'cs-glow flick';
      later(() => { flash.animate([{ opacity: 0 }, { opacity: .5 }, { opacity: 0 }], { duration: 300 }); }, 350);
      later(showLogo, 450);
    }
    function finish() {
      if (finished) return; finished = true;
      if (!introDone) { pendingDone = true; finished = false; return; }
      later(() => root.classList.add('out'), 350);
    }
    return {
      start(opts = {}) {
        reset(); Object.assign(cfg, opts);
        const go = () => { placeGlows(); buildMark(); (opts.mode === 'full' || (opts.mode !== 'short' && fullDue())) ? full() : short(); };
        face.onload = go; face.onerror = () => { showLogo(); };
        if (face.getAttribute('src') === cfg.img && face.complete) { go(); } else { face.src = cfg.img; }
      },
      step(pct, label, detail) { root.classList.remove('warn'); pct = Math.max(0, Math.min(100, pct)); bar.style.width = pct + '%'; countTo(pct); lbl.textContent = pct >= 100 ? 'ONLINE' : 'INITIALIZING'; if (label) typeOut(label); sub.textContent = detail || ''; },
      warn(label, detail) { root.classList.add('warn'); lbl.textContent = 'HOLDING'; typeOut(label); sub.textContent = detail || ''; },
      done() { pendingDone = true; finish(); },
      skip() { clear(); introDone = true; logo.className = 'show'; root.classList.add('out'); },
      setEye(which, x, y) { cfg[which === 'L' ? 'eyeL' : 'eyeR'] = [x, y]; placeGlows(); },
      place: placeGlows, build: buildMark, cfg, eyePx, root, face
    };
  })();
  
  window.COSIntro = COSSplash;
  var gone = false, t0 = Date.now(), last = '';
  function vis(id){ var e = document.getElementById(id); return !!(e && !e.classList.contains('hidden') && e.offsetParent !== null); }
  function step(p, a, b){ if (a === last) return; last = a; COSSplash.step(p, a, b); }
  function end(){ if (gone) return; gone = true; clearInterval(iv); COSSplash.done(); setTimeout(function(){ el.remove(); st.remove(); }, 1500); }
  document.addEventListener('pointerdown', function(){ if (!gone) { gone = true; clearInterval(iv); COSSplash.skip(); setTimeout(function(){ el.remove(); st.remove(); }, 900); } }, { capture: true, once: true });
  COSSplash.start({});
  step(8, 'Waking the sentinel\u2026', 'core systems');
  var iv = setInterval(function(){
    var now = Date.now();
    if (now - t0 > 14000) { step(100, 'All eyes online', 'COS is watching'); return end(); }
    if (vis('authView') || vis('forcePasswordView')) { step(100, 'Sign in to continue', 'operator required'); return end(); }
    if (document.getElementById('sessionLoading')) { step(22, 'Authenticating operator\u2026', 'secure handshake'); return; }
    var frames = Array.prototype.filter.call(document.querySelectorAll('iframe'), function(f){ return /operations\/dist\/index\.html/.test(f.getAttribute('src') || ''); });
    if (!frames.length) { if (now - t0 > 3000) { step(100, 'All eyes online', 'COS is watching'); end(); } return; }
    var board = null, shell = false;
    frames.forEach(function(f){ try { var d = f.contentDocument; if (!d) return; if (d.querySelector('.operations-shell')) shell = true; board = board || d.querySelector('[data-cos-board]'); } catch (e) {} });
    var s = board && board.getAttribute('data-cos-board');
    if (s === 'official') { step(100, 'All eyes online', 'COS is watching'); return end(); }
    if (s === 'cameras') return step(85, 'Restoring last Fleet board\u2026', 'reading mHelp');
    if (board) return step(62, 'Sweeping the field\u2026', 'reading cameras');
    if (shell) return step(41, 'Linking COS uplinks\u2026', 'opening the Fleet board');
  }, 150);
})();
