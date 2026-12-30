/* COS opening intro (James, 17 Dec 2026): Vision, the COS robot, fades in, a red target locks on his left eye, the camera
   pushes into it and it settles into the COS eye above "COS", which then looks around while COS loads. The bar follows the
   real steps: sign-in, then the board's own data-cos-board (loading / cameras / official), the same signal
   cos-launch-hold.js waits on. The full intro (about 2.5 s since 29 Dec) plays on every open (James, 17 Dec, and again 18 Dec 9:12 AM: "I want my robot intro"; the once-a-day trial that morning hid it). There is no skip (18 Dec). It never takes clicks (pointer-events:none), never shows in a frame or under
   automation, stays up while COS signs in or holds for the board (so the older splash is never seen), and leaves the sign-in screen as soon as the logo is up. Pictures: ./cos-intro/. */
(function(){
  if (window.top !== window || navigator.webdriver || !document.body) { document.documentElement.classList.remove('cos-intro-pre'); return; }
  var me = document.currentScript, BASE = me ? me.src.replace(/[^/]*$/, '') : './cos-intro/';
  var st = document.createElement('style'); st.textContent = "\n:root{--navy:#0a1b33;--navy2:#12284a;--red:#e3262d;--amber:#f2a516}\n#cos-splash{position:fixed;inset:0;z-index:1000000;pointer-events:none;font-family:system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;color:#fff;background:#000;overflow:hidden;cursor:pointer;transition:opacity .5s ease}\n#cos-splash.out{opacity:0;pointer-events:none}\n#cs-cam{position:absolute;inset:0;will-change:transform;transform-origin:0 0;background:#000;transition:opacity .45s ease}\n#cs-cam.gone{opacity:0;transition:opacity .6s ease}\n#cs-dark{position:absolute;inset:0;opacity:0;pointer-events:none;will-change:background,opacity}\n#cs-face{position:absolute;left:0;top:11%;width:100%;height:78%;object-fit:fill;-webkit-mask:radial-gradient(ellipse 50% 50% at 50% 46%,#000 62%,rgba(0,0,0,.6) 80%,transparent 100%);mask:radial-gradient(ellipse 50% 50% at 50% 46%,#000 62%,rgba(0,0,0,.6) 80%,transparent 100%);filter:brightness(0) contrast(1.15) blur(6px);transition:filter .7s cubic-bezier(.3,.6,.3,1)}\n#cos-splash.lit #cs-face{filter:brightness(1) contrast(1.05) blur(0)}\n#cs-rev{position:absolute;inset:0;transform:scale(1.1);transition:transform 1.1s cubic-bezier(.2,.6,.2,1)}\n#cos-splash.lit #cs-rev{transform:scale(1)}\n#cs-sweep{position:absolute;inset:-20%;pointer-events:none;mix-blend-mode:overlay;opacity:0;background:linear-gradient(105deg,transparent 40%,rgba(160,190,255,.0) 44%,rgba(200,220,255,.75) 50%,rgba(160,190,255,0) 56%,transparent 60%);transform:translateX(-70%)}\n#cos-splash.sweep #cs-sweep{opacity:1;transform:translateX(70%);transition:transform .6s cubic-bezier(.4,0,.2,1)}\n#cs-scan{position:absolute;left:0;right:0;height:2px;top:-4px;background:rgba(227,38,45,.8);box-shadow:0 0 14px #e3262d;opacity:0;pointer-events:none}\n#cos-splash.scan #cs-scan{animation:csscan .6s ease-in-out forwards}\n@keyframes csscan{0%{top:0;opacity:0}15%{opacity:.9}100%{top:100%;opacity:0}}\n@media (max-aspect-ratio:4/5){#cs-title{bottom:24%!important}}\n#cs-title{position:absolute;left:0;right:0;bottom:12%;text-align:center;pointer-events:none;opacity:0;transform:translateY(12px);transition:opacity .35s ease,transform .5s cubic-bezier(.2,.7,.2,1)}\n#cos-splash.titled #cs-title{opacity:1;transform:none}\n#cos-splash.untitled #cs-title{opacity:0;transform:translateY(-6px);transition:opacity .25s}\n#cs-name{width:min(78vw,40vh,520px);margin:0 auto;filter:drop-shadow(-2px 0 6px rgba(227,38,45,.4)) drop-shadow(2px 0 6px rgba(227,38,45,.4)) drop-shadow(0 4px 8px #000)}\n#cs-name svg{display:block;width:100%;height:auto;overflow:visible}\n#cos-splash.titled #cs-nglint{animation:csnglint .6s .15s ease-in-out forwards}\n@keyframes csnglint{0%{opacity:1;transform:translateX(0)}100%{opacity:1;transform:translateX(620px)}}\n#cs-by{margin-top:6px;font:clamp(10px,1.4vw,13px)/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.45em;padding-left:.45em;color:#ff5a5f}\n#cs-ret{position:absolute;pointer-events:none;opacity:0;border:0}\n#cs-ret i{position:absolute;width:22%;height:22%;border:2px solid #e3262d;box-shadow:0 0 8px rgba(227,38,45,.8)}\n#cs-ret i:nth-child(1){left:0;top:0;border-right:0;border-bottom:0}#cs-ret i:nth-child(2){right:0;top:0;border-left:0;border-bottom:0}\n#cs-ret i:nth-child(3){left:0;bottom:0;border-right:0;border-top:0}#cs-ret i:nth-child(4){right:0;bottom:0;border-left:0;border-top:0}\n#cs-ret b{position:absolute;left:0;right:0;top:calc(100% + 8px);text-align:center;font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.3em;color:#ff5a5f;white-space:nowrap}\n.cs-glow{position:absolute;border-radius:50%;pointer-events:none;opacity:0;mix-blend-mode:screen;\n background:radial-gradient(circle,rgba(0,0,0,0) 0,rgba(0,0,0,0) 13%,rgba(255,70,70,.85) 16%,rgba(227,38,45,.45) 25%,rgba(227,38,45,.12) 48%,rgba(227,38,45,0) 70%)}\n.cs-glow.flick{animation:csflick .85s steps(1) forwards}\n.cs-glow.on{opacity:.55;animation:cspulse 2.2s ease-in-out infinite}\n@keyframes csflick{0%{opacity:1}12%{opacity:0}22%{opacity:1}30%{opacity:.15}42%{opacity:1}100%{opacity:.9}}\n@keyframes cspulse{0%,100%{opacity:.35}50%{opacity:.7}}\n#cs-vig{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 45%,rgba(0,0,0,.75) 100%)}\n#cs-flash{position:absolute;inset:0;background:var(--red);opacity:0;pointer-events:none}\n#cs-logo{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;opacity:0}\n#cs-logo.show{opacity:1}\n#cs-mark{opacity:0;transition:opacity .6s ease}\n#cs-logo.show #cs-mark{opacity:1}\n#cs-mark{position:relative;width:min(44vw,36vh,300px);aspect-ratio:1;transition:opacity .6s ease}\n#cs-mark>div{position:absolute;border-radius:50%;background-repeat:no-repeat}\n#cs-lens{inset:5%;-webkit-mask:radial-gradient(circle closest-side,#000 64%,transparent 74%);mask:radial-gradient(circle closest-side,#000 64%,transparent 74%)}\n#cs-blk{inset:22%;background:radial-gradient(circle,#000 55%,#05070b 75%,rgba(0,0,0,0) 100%)}\n#cs-sock{left:22%;top:22%;width:56%;height:56%;overflow:hidden;perspective:calc(var(--u,2px)*70);background:#000}\n#cs-ball{position:absolute;inset:0;transform-style:preserve-3d;transform-origin:50% 50% calc(var(--u,2px)*-38);will-change:transform}\n#cs-iris{position:absolute;border-radius:50%;background-repeat:no-repeat;left:10.714%;top:10.714%;width:78.571%;height:78.571%;-webkit-mask:radial-gradient(circle,#000 78%,transparent 100%);mask:radial-gradient(circle,#000 78%,transparent 100%);will-change:transform;backface-visibility:hidden}\n#cs-cor{position:absolute;left:30%;top:24%;width:16%;height:10%;border-radius:50%;background:radial-gradient(ellipse,rgba(255,255,255,.4),rgba(255,255,255,0) 70%);transform:translateZ(calc(var(--u,2px)*4)) rotate(-30deg)}\n#cs-vig2{position:absolute;inset:0;border-radius:50%;pointer-events:none;background:radial-gradient(circle at 50% 42%,rgba(0,0,0,0) 40%,rgba(0,0,0,.5) 66%,#000 92%);box-shadow:inset 0 0 calc(var(--u,2px)*3) calc(var(--u,2px)*1.5) #000}\n#cs-hex{position:absolute;left:50%;top:50%;width:29.9%;height:27.5%;transform:translate(-50%,-50%) translateZ(calc(var(--u,2px)*-5)) scale(1.12);background:#000;clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%);box-shadow:none}\n.cs-ehd{position:absolute;pointer-events:none;-webkit-mask:radial-gradient(circle,#000 60%,transparent 71%);mask:radial-gradient(circle,#000 60%,transparent 71%);filter:brightness(0);transition:filter .7s cubic-bezier(.3,.6,.3,1)}\n#cos-splash.lit .cs-ehd{filter:brightness(1)}\n.cs-hx{position:absolute;background:#000;clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%);pointer-events:none}\n#cs-shine{left:24%;top:20%;width:14%;height:9%;background:radial-gradient(ellipse,rgba(255,255,255,.55),rgba(255,255,255,0) 70%);transform:rotate(-30deg)}\n@keyframes csspin{to{transform:rotate(360deg)}}\n#cs-bzw{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;opacity:0;transform:rotate(-70deg) scale(1.18)}\n#cs-gear{transform-origin:50px 50px;animation:csspin 40s linear infinite}\n#cs-scan2{transform-origin:50px 50px;animation:csspin 5s linear infinite}\n#cs-led2{animation:csled2 1.4s ease-in-out infinite}\n@keyframes csled2{50%{opacity:.2}}\n#cs-logo.show #cs-bzw{opacity:1;transform:none;transition:opacity .6s .1s,transform 1.3s .1s cubic-bezier(.2,.85,.25,1)}\n#cs-mark{filter:drop-shadow(0 0 26px rgba(227,38,45,.16))}\n\n#cs-wm{position:relative;margin-top:22px;width:min(46vw,26vh,230px);opacity:0;transform:translateY(8px) scale(.94);transition:opacity .6s .35s,transform .9s .35s cubic-bezier(.2,.8,.2,1);filter:drop-shadow(-2px 0 5px rgba(227,38,45,.35)) drop-shadow(2px 0 5px rgba(227,38,45,.35)) drop-shadow(0 4px 6px #000)}\n#cs-wm svg{display:block;width:100%;height:auto;overflow:visible}\n#cs-logo.show #cs-wglint{animation:csglint 1.4s 1.1s ease-in-out forwards}\n@keyframes csglint{0%{opacity:1;transform:translateX(0)}100%{opacity:1;transform:translateX(400px)}}\n background:linear-gradient(100deg,transparent 0 38%,rgba(255,255,255,.95) 48%,transparent 58%) -150% 0/220% 100% no-repeat,linear-gradient(180deg,#f4f7fb 0%,#c9d6e6 30%,#6d8fbf 48%,#1d3352 52%,#4a6a92 70%,#dfe7f2 100%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:1px rgba(10,20,36,.6);filter:drop-shadow(0 0 1px rgba(255,70,80,.55)) drop-shadow(-2px 0 6px rgba(227,38,45,.35)) drop-shadow(2px 0 6px rgba(227,38,45,.35)) drop-shadow(0 4px 6px #000)}\n#cs-wm::after{content:\"\";position:absolute;left:4%;right:4%;bottom:-10px;height:1px;background:linear-gradient(90deg,transparent,rgba(227,38,45,.9) 30%,#ff5a5f 50%,rgba(227,38,45,.9) 70%,transparent);box-shadow:0 0 8px rgba(227,38,45,.8)}\n#cs-tg{display:flex;align-items:center;gap:12px;margin-top:20px;font:700 clamp(10px,1.7vh,13px)/1 system-ui,-apple-system,\"Segoe UI\",sans-serif;letter-spacing:.42em;padding-left:.42em;color:#9fb3cc;opacity:0;transition:opacity .6s .7s}\n#cs-tg::before,#cs-tg::after{content:\"\";width:clamp(18px,5vw,42px);height:1px;background:linear-gradient(90deg,transparent,#5c7fb0)}\n#cs-tg::after{background:linear-gradient(270deg,transparent,#5c7fb0)}\n#cs-logo.show #cs-tg{opacity:1}\n#cs-logo.show #cs-wm{opacity:1;transform:none}\n#cs-load{width:min(70vw,360px);margin-top:30px;opacity:0;transition:opacity .4s .8s}\n#cs-row{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;font:11px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.2em;color:#ff5a5f}\n#cs-pct{color:#fff;font-size:13px;letter-spacing:.05em}\n#cs-logo.show #cs-load{opacity:1}\n#cs-bar{position:relative;height:5px;background:#1a0b10;border:1px solid rgba(227,38,45,.45);border-radius:4px;overflow:hidden;box-shadow:0 0 12px rgba(227,38,45,.25)}\n#cs-bar i{position:relative;display:block;height:100%;width:0;background:linear-gradient(90deg,#8e0f15,#e3262d 70%,#ff6b6f);box-shadow:0 0 10px #e3262d;transition:width .5s cubic-bezier(.3,.7,.3,1),background .3s;overflow:hidden}\n#cs-bar i::after{content:\"\";position:absolute;top:0;bottom:0;width:40%;left:-40%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);animation:csshine 1.1s linear infinite}\n@keyframes csshine{to{left:110%}}\n#cs-st{margin-top:12px;min-height:18px;font:13px/1.35 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#f1f4f8;text-align:center;letter-spacing:.06em}\n#cs-st::after{content:\"\\2588\";color:#e3262d;margin-left:3px;animation:csblink .8s steps(1) infinite}\n@keyframes csblink{50%{opacity:0}}\n#cs-sub{margin-top:4px;min-height:14px;font:11px/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#7f93ad;text-align:center;letter-spacing:.12em}\n#cos-splash.warn #cs-bar i{background:var(--amber);box-shadow:0 0 10px var(--amber)}\n#cos-splash.warn #cs-st{color:var(--amber)}\n\n@media (prefers-reduced-motion:reduce){#cs-face,#cs-logo,#cs-bzw,#cs-wm,#cs-tg,#cs-load{transition:none!important}}\n"; document.head.appendChild(st);
  var wrap = document.createElement('div'); wrap.innerHTML = "<div id=\"cos-splash\" role=\"img\" aria-label=\"COS, Cameras Onsite, loading\">\n  <div id=\"cs-cam\">\n    <div id=\"cs-rev\">\n    <img id=\"cs-face\" alt=\"\">\n    <img id=\"cs-eyehd\" class=\"cs-ehd\" data-src=\"eye.jpg\" alt=\"\">\n    <img id=\"cs-eyehr\" class=\"cs-ehd\" data-src=\"eyeR.jpg\" alt=\"\">\n    <div class=\"cs-glow\" id=\"cs-gl\"></div>\n    <div class=\"cs-glow\" id=\"cs-gr\"></div>\n    <div class=\"cs-hx\" id=\"cs-hl\"></div>\n    <div class=\"cs-hx\" id=\"cs-hr\"></div>\n    </div>\n    <div id=\"cs-sweep\"></div>\n    <div id=\"cs-ret\"><i></i><i></i><i></i><i></i><b>TARGET LOCK</b></div>\n  </div>\n  <div id=\"cs-dark\"></div>\n  <div id=\"cs-scan\"></div>\n  <div id=\"cs-title\"><div id=\"cs-name\" aria-label=\"VISION\"><svg viewBox=\"0 0 464 100\" aria-hidden=\"true\">\n        <defs>\n          <linearGradient id=\"cs-ng\" gradientUnits=\"userSpaceOnUse\" x1=\"0\" y1=\"14\" x2=\"0\" y2=\"86\"><stop offset=\"0\" stop-color=\"#f4f7fb\"/><stop offset=\".3\" stop-color=\"#b9c9de\"/><stop offset=\".47\" stop-color=\"#5f80ab\"/><stop offset=\".5\" stop-color=\"#14263f\"/><stop offset=\".56\" stop-color=\"#3d5c85\"/><stop offset=\".8\" stop-color=\"#c9d6e6\"/><stop offset=\"1\" stop-color=\"#7f97b8\"/></linearGradient>\n          <linearGradient id=\"cs-ngl\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#fff\" stop-opacity=\"0\"/><stop offset=\".5\" stop-color=\"#fff\" stop-opacity=\".9\"/><stop offset=\"1\" stop-color=\"#fff\" stop-opacity=\"0\"/></linearGradient>\n          <mask id=\"cs-nmask\"><g fill=\"none\" stroke=\"#fff\" stroke-width=\"13\" stroke-linejoin=\"miter\"><path transform=\"translate(0 0)\" d=\"M14 20V42L34 80H50L70 42V20\"/><path transform=\"translate(70 0)\" d=\"M42 20V80\"/><path transform=\"translate(140 0)\" d=\"M70 20H28L14 34V43L24 50H60L70 57V66L56 80H14\"/><path transform=\"translate(225 0)\" d=\"M42 20V80\"/><path transform=\"translate(290 0)\" d=\"M28 20H56L70 34V66L56 80H28L14 66V34Z\"/><path transform=\"translate(380 0)\" d=\"M14 80V20H24L60 80H70V20\"/></g></mask>\n        </defs>\n        <g fill=\"none\" stroke-linejoin=\"miter\"><g stroke=\"#03070e\" stroke-width=\"15.5\"><path transform=\"translate(0 0)\" d=\"M14 20V42L34 80H50L70 42V20\"/><path transform=\"translate(70 0)\" d=\"M42 20V80\"/><path transform=\"translate(140 0)\" d=\"M70 20H28L14 34V43L24 50H60L70 57V66L56 80H14\"/><path transform=\"translate(225 0)\" d=\"M42 20V80\"/><path transform=\"translate(290 0)\" d=\"M28 20H56L70 34V66L56 80H28L14 66V34Z\"/><path transform=\"translate(380 0)\" d=\"M14 80V20H24L60 80H70V20\"/></g><g stroke=\"url(#cs-ng)\" stroke-width=\"13\"><path transform=\"translate(0 0)\" d=\"M14 20V42L34 80H50L70 42V20\"/><path transform=\"translate(70 0)\" d=\"M42 20V80\"/><path transform=\"translate(140 0)\" d=\"M70 20H28L14 34V43L24 50H60L70 57V66L56 80H14\"/><path transform=\"translate(225 0)\" d=\"M42 20V80\"/><path transform=\"translate(290 0)\" d=\"M28 20H56L70 34V66L56 80H28L14 66V34Z\"/><path transform=\"translate(380 0)\" d=\"M14 80V20H24L60 80H70V20\"/></g></g>\n        <g mask=\"url(#cs-nmask)\"><rect x=\"0\" y=\"48.6\" width=\"464\" height=\"1.3\" fill=\"#03070e\"/><rect x=\"0\" y=\"16\" width=\"464\" height=\".8\" fill=\"#fff\" opacity=\".35\"/><rect id=\"cs-nglint\" x=\"-90\" y=\"0\" width=\"80\" height=\"100\" fill=\"url(#cs-ngl)\" opacity=\"0\"/></g>\n        <g fill=\"#ff3b41\"><rect x=\"10\" y=\"23.5\" width=\"2.6\" height=\"2.6\"/><rect x=\"451.5\" y=\"73.8\" width=\"2.6\" height=\"2.6\"/></g>\n      </svg></div><div id=\"cs-by\">COS SENTINEL &middot; CAMERAS ONSITE</div></div>\n  <div id=\"cs-flash\"></div>\n  <div id=\"cs-logo\">\n    <div id=\"cs-mark\" aria-hidden=\"true\">\n      <div id=\"cs-lens\"></div>\n      <div id=\"cs-blk\"></div>\n      <div id=\"cs-sock\"><div id=\"cs-ball\"><div id=\"cs-iris\"></div><span id=\"cs-hex\"></span><i id=\"cs-cor\"></i></div><i id=\"cs-vig2\"></i></div>\n      <div id=\"cs-shine\"></div>\n      <svg id=\"cs-bzw\" viewBox=\"0 0 100 100\" aria-hidden=\"true\">\n        <defs>\n          <linearGradient id=\"cs-pl\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#8aa7cf\"/><stop offset=\".18\" stop-color=\"#2a4568\"/><stop offset=\".4\" stop-color=\"#0b1526\"/><stop offset=\".55\" stop-color=\"#3d5c85\"/><stop offset=\".72\" stop-color=\"#0d1a2e\"/><stop offset=\".9\" stop-color=\"#6d8fbf\"/><stop offset=\"1\" stop-color=\"#1a2f50\"/></linearGradient>\n          <linearGradient id=\"cs-st\" x1=\"0\" y1=\"1\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#c9d6e6\"/><stop offset=\".35\" stop-color=\"#3a5070\"/><stop offset=\".6\" stop-color=\"#dfe7f2\"/><stop offset=\"1\" stop-color=\"#2a3d58\"/></linearGradient>\n          <radialGradient id=\"cs-bolt\" cx=\".35\" cy=\".3\" r=\".8\"><stop offset=\"0\" stop-color=\"#e6edf6\"/><stop offset=\".45\" stop-color=\"#6a7f9c\"/><stop offset=\"1\" stop-color=\"#151f30\"/></radialGradient>\n        </defs>\n        <circle cx=\"50\" cy=\"50\" r=\"33.6\" fill=\"none\" stroke=\"#000\" stroke-width=\"1.2\"/>\n        <circle cx=\"50\" cy=\"50\" r=\"34.1\" fill=\"none\" stroke=\"url(#cs-st)\" stroke-width=\".45\"/>\n        <g id=\"cs-plates\" transform=\"rotate(-87.5 50 50)\">\n          <circle cx=\"50\" cy=\"50\" r=\"36.5\" fill=\"none\" stroke=\"url(#cs-pl)\" stroke-width=\"3.8\" stroke-dasharray=\"25.482 3.185\"/>\n          <circle cx=\"50\" cy=\"50\" r=\"34.75\" fill=\"none\" stroke=\"#b8c8de\" stroke-opacity=\".55\" stroke-width=\".25\" stroke-dasharray=\"24.260 3.033\"/>\n          <circle cx=\"50\" cy=\"50\" r=\"38.25\" fill=\"none\" stroke=\"#000\" stroke-opacity=\".8\" stroke-width=\".3\" stroke-dasharray=\"26.704 3.338\"/>\n        </g>\n        <polygon points=\"65.05,16.90 63.97,17.53 62.89,16.90 62.89,15.65 63.97,15.03 65.05,15.65\" fill=\"url(#cs-bolt)\" stroke=\"#02050b\" stroke-width=\".35\"/><circle cx=\"63.97\" cy=\"16.28\" r=\".38\" fill=\"#05080f\"/><polygon points=\"84.80,36.66 83.72,37.28 82.64,36.66 82.64,35.41 83.72,34.78 84.80,35.41\" fill=\"url(#cs-bolt)\" stroke=\"#02050b\" stroke-width=\".35\"/><circle cx=\"83.72\" cy=\"36.03\" r=\".38\" fill=\"#05080f\"/><polygon points=\"84.80,64.59 83.72,65.22 82.64,64.59 82.64,63.34 83.72,62.72 84.80,63.34\" fill=\"url(#cs-bolt)\" stroke=\"#02050b\" stroke-width=\".35\"/><circle cx=\"83.72\" cy=\"63.97\" r=\".38\" fill=\"#05080f\"/><polygon points=\"65.05,84.35 63.97,84.97 62.89,84.35 62.89,83.10 63.97,82.47 65.05,83.10\" fill=\"url(#cs-bolt)\" stroke=\"#02050b\" stroke-width=\".35\"/><circle cx=\"63.97\" cy=\"83.72\" r=\".38\" fill=\"#05080f\"/><polygon points=\"37.11,84.35 36.03,84.97 34.95,84.35 34.95,83.10 36.03,82.47 37.11,83.10\" fill=\"url(#cs-bolt)\" stroke=\"#02050b\" stroke-width=\".35\"/><circle cx=\"36.03\" cy=\"83.72\" r=\".38\" fill=\"#05080f\"/><polygon points=\"17.36,64.59 16.28,65.22 15.20,64.59 15.20,63.34 16.28,62.72 17.36,63.34\" fill=\"url(#cs-bolt)\" stroke=\"#02050b\" stroke-width=\".35\"/><circle cx=\"16.28\" cy=\"63.97\" r=\".38\" fill=\"#05080f\"/><polygon points=\"17.36,36.66 16.28,37.28 15.20,36.66 15.20,35.41 16.28,34.78 17.36,35.41\" fill=\"url(#cs-bolt)\" stroke=\"#02050b\" stroke-width=\".35\"/><circle cx=\"16.28\" cy=\"36.03\" r=\".38\" fill=\"#05080f\"/><polygon points=\"37.11,16.90 36.03,17.53 34.95,16.90 34.95,15.65 36.03,15.03 37.11,15.65\" fill=\"url(#cs-bolt)\" stroke=\"#02050b\" stroke-width=\".35\"/><circle cx=\"36.03\" cy=\"16.28\" r=\".38\" fill=\"#05080f\"/>\n        <circle cx=\"50\" cy=\"50\" r=\"39.6\" fill=\"none\" stroke=\"#03060c\" stroke-width=\"1.6\"/>\n        <g id=\"cs-gear\"><circle cx=\"50\" cy=\"50\" r=\"40.6\" fill=\"none\" stroke=\"url(#cs-st)\" stroke-width=\"1.5\" stroke-dasharray=\".9 1.25\"/></g>\n        <g id=\"cs-scan2\"><circle cx=\"50\" cy=\"50\" r=\"39.6\" fill=\"none\" stroke=\"#ff3b41\" stroke-width=\".7\" stroke-dasharray=\"9 240\" stroke-linecap=\"round\" opacity=\".95\"/></g>\n        <circle cx=\"50\" cy=\"50\" r=\"41.9\" fill=\"none\" stroke=\"url(#cs-st)\" stroke-width=\".35\" opacity=\".8\"/>\n        <rect x=\"48.6\" y=\"6.9\" width=\"2.8\" height=\"1.7\" rx=\".3\" fill=\"#0d1a2e\" stroke=\"#6d8fbf\" stroke-width=\".2\"/>\n        <circle id=\"cs-led2\" cx=\"50\" cy=\"7.75\" r=\".5\" fill=\"#ff3b41\"/>\n      </svg>\n    </div>\n    <div id=\"cs-wm\" aria-label=\"COS\"><svg viewBox=\"0 0 300 100\" aria-hidden=\"true\">\n      <defs>\n        <linearGradient id=\"cs-wg\" gradientUnits=\"userSpaceOnUse\" x1=\"0\" y1=\"14\" x2=\"0\" y2=\"86\"><stop offset=\"0\" stop-color=\"#f4f7fb\"/><stop offset=\".3\" stop-color=\"#b9c9de\"/><stop offset=\".47\" stop-color=\"#5f80ab\"/><stop offset=\".5\" stop-color=\"#14263f\"/><stop offset=\".56\" stop-color=\"#3d5c85\"/><stop offset=\".8\" stop-color=\"#c9d6e6\"/><stop offset=\"1\" stop-color=\"#7f97b8\"/></linearGradient>\n        <linearGradient id=\"cs-wgl\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#fff\" stop-opacity=\"0\"/><stop offset=\".5\" stop-color=\"#fff\" stop-opacity=\".9\"/><stop offset=\"1\" stop-color=\"#fff\" stop-opacity=\"0\"/></linearGradient>\n        <mask id=\"cs-wmask\"><g fill=\"none\" stroke=\"#fff\" stroke-width=\"13\" stroke-linejoin=\"miter\"><path d=\"M70 20H28L14 34V66L28 80H70\"/><path d=\"M133 20H161L175 34V66L161 80H133L119 66V34Z\"/><path d=\"M280 20H238L224 34V43L234 50H270L280 57V66L266 80H224\"/></g></mask>\n      </defs>\n      <g fill=\"none\" stroke-linejoin=\"miter\">\n        <g stroke=\"#03070e\" stroke-width=\"15.5\"><path d=\"M70 20H28L14 34V66L28 80H70\"/><path d=\"M133 20H161L175 34V66L161 80H133L119 66V34Z\"/><path d=\"M280 20H238L224 34V43L234 50H270L280 57V66L266 80H224\"/></g>\n        <g stroke=\"url(#cs-wg)\" stroke-width=\"13\"><path d=\"M70 20H28L14 34V66L28 80H70\"/><path d=\"M133 20H161L175 34V66L161 80H133L119 66V34Z\"/><path d=\"M280 20H238L224 34V43L234 50H270L280 57V66L266 80H224\"/></g>\n      </g>\n      <g mask=\"url(#cs-wmask)\">\n        <rect x=\"0\" y=\"48.6\" width=\"300\" height=\"1.3\" fill=\"#03070e\"/>\n        <rect x=\"0\" y=\"16\" width=\"300\" height=\".8\" fill=\"#fff\" opacity=\".35\"/>\n        <rect id=\"cs-wglint\" x=\"-80\" y=\"0\" width=\"70\" height=\"100\" fill=\"url(#cs-wgl)\" opacity=\"0\"/>\n      </g>\n      <g fill=\"#ff3b41\"><rect x=\"66\" y=\"23.5\" width=\"2.6\" height=\"2.6\"/><rect x=\"276\" y=\"73.8\" width=\"2.6\" height=\"2.6\"/></g>\n    </svg></div>\n    <div id=\"cs-tg\">CAMERAS ONSITE</div>\n    <div id=\"cs-load\"><div id=\"cs-row\"><span id=\"cs-lbl\">SYSTEM BOOT</span><span id=\"cs-pct\">0%</span></div><div id=\"cs-bar\"><i></i></div><div id=\"cs-st\"></div><div id=\"cs-sub\"></div></div>\n  </div>\n  \n</div>"; var el = wrap.firstElementChild;
  Array.prototype.forEach.call(el.querySelectorAll('[data-src]'), function(i){ i.src = BASE + i.getAttribute('data-src'); });
  document.body.appendChild(el);
  document.documentElement.classList.remove('cos-intro-pre');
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
      later(() => { gl.className = gr.className = 'cs-glow flick'; }, 40);
      later(() => { root.classList.add('lit'); gl.className = gr.className = 'cs-glow on'; }, 200);
      later(() => root.classList.add('scan'), 250);
      later(() => root.classList.add('sweep'), 450);
      later(() => root.classList.add('titled'), 500);
      later(() => {
        const p = eyePx(cfg.zoomEye === 'L' ? cfg.eyeL : cfg.eyeR), big = p.d * 6, sm = p.d * 2.8;
        Object.assign(ret.style, { left: (p.x - big / 2) + 'px', top: (p.y - big / 2) + 'px', width: big + 'px', height: big + 'px' });
        ret.animate([
          { opacity: 0, left: (p.x - big / 2) + 'px', top: (p.y - big / 2) + 'px', width: big + 'px', height: big + 'px' },
          { opacity: 1, left: (p.x - sm / 2) + 'px', top: (p.y - sm / 2) + 'px', width: sm + 'px', height: sm + 'px', offset: .7 },
          { opacity: 1, left: (p.x - sm / 2) + 'px', top: (p.y - sm / 2) + 'px', width: sm + 'px', height: sm + 'px' }
        ], { duration: 380, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' });
      }, 1000);
      later(() => { root.classList.add('untitled'); }, 1300);
      later(() => {
        ret.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
        const p = eyePx(cfg.zoomEye === 'L' ? cfg.eyeL : cfg.eyeR);
        const mr = mark.getBoundingClientRect(), rr = root.getBoundingClientRect();
        const W = rr.width, H = rr.height;
        const A = { x: p.x, y: p.y, r: p.d };
        const B = { x: W / 2, y: H / 2, r: Math.max(Math.min(W, H) * 0.2, p.d * 2.2) };
        const C = { x: mr.left - rr.left + mr.width / 2, y: mr.top - rr.top + mr.height / 2, r: mr.width * 0.22 };
        const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const sm = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
        const lerp = (a, b, t) => a + (b - a) * t;
        const T1 = 850, T2 = 0, t0 = performance.now();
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
      }, 1420);
      later(() => { logo.className = 'show'; cam.className = 'gone'; }, 2270);
      later(() => { logo.classList.add('look'); startLook(); }, 2650);
      later(() => { introDone = true; markFull(); if (pendingDone) finish(); }, 2700);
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
  /* No skip (James, 18 Dec 2026: "Skip button on the bottom is unnecessary"). The robot stays over the older COS
     splash for as long as COS is signing in or holding for the board, so that older screen is never what he sees.
     If the sign-in stalls past 15 s the robot says so, and a tap then loads COS again. */
  var stalled = false;
  document.addEventListener('pointerdown', function(){ if (!gone && stalled) location.reload(); }, { capture: true });
  COSSplash.start({ mode: 'full' });
  step(8, 'Waking the sentinel\u2026', 'core systems');
  var iv = setInterval(function(){
    var now = Date.now();
    var signing = !!document.getElementById('sessionLoading'), holding = !!document.getElementById('cosLaunchHold');
    if (now - t0 > 14000 && !signing && !holding) { step(100, 'All eyes online', 'COS is watching'); return end(); }
    if (vis('authView') || vis('forcePasswordView')) { step(100, 'Sign in to continue', 'operator required'); return end(); }
    if (signing) {
      if (now - t0 > 15000) { if (!stalled) { stalled = true; last = ''; COSSplash.warn('Taking longer than expected', 'tap anywhere to try again'); } }
      else step(22, 'Authenticating operator\u2026', 'secure handshake');
      return;
    }
    stalled = false;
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
