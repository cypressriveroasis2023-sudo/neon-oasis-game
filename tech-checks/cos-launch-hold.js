/* The COS opening screen stays up after sign-in until the board has its official numbers (James, 11 Dec 2026: before, a
   blank screen, "Verifying", an empty board and a not-official count flashed by in turn). app.js removes #sessionLoading
   once signed in; a copy (#cosLaunchHold) then covers the page while the COS app opens. It never takes clicks, gives up
   after 12 s, and stays away from the sign-in screen and from pages with no board. */
(function(){
  var splash=document.getElementById('sessionLoading'); if(!splash||!window.MutationObserver)return;
  var copy=splash.cloneNode(true); copy.id='cosLaunchHold'; copy.removeAttribute('role'); copy.setAttribute('aria-hidden','true');
  var mo=new MutationObserver(function(){ if(document.getElementById('sessionLoading'))return; mo.disconnect(); setTimeout(hold,0); });
  mo.observe(splash.parentNode,{childList:true});
  function visible(id){var e=document.getElementById(id);return !!(e&&!e.classList.contains('hidden')&&e.offsetParent!==null);}
  function hold(){
    if(visible('authView')||visible('forcePasswordView'))return;
    document.body.appendChild(copy);
    var st=copy.querySelector('.visionLaunchStatus'),bar=copy.querySelector('.cosLaunchBar i'),t0=Date.now(),shellAt=0;
    function step(t,p){if(st&&st.textContent!==t)st.textContent=t;if(bar)bar.style.width=p+'%';}
    function done(){clearInterval(iv);step('Ready',100);copy.classList.add('cosLaunchOut');setTimeout(function(){copy.remove();},380);}
    step('Opening the board\u2026',35);
    var iv=setInterval(function(){
      var now=Date.now(); if(now-t0>12000)return done();
      var frames=Array.prototype.filter.call(document.querySelectorAll('iframe'),function(f){return /operations\/dist\/index\.html/.test(f.getAttribute('src')||'');});
      if(!frames.length){ if(now-t0>1500)done(); return; }
      var board=null,shell=false,home=false;
      frames.forEach(function(f){try{var d=f.contentDocument;if(!d)return;if(d.querySelector('.operations-shell'))shell=true;if(d.documentElement.getAttribute('data-cos-home')==='on'&&d.querySelector('.crg-home'))home=true;board=board||d.querySelector('[data-cos-board]');}catch(e){}});
      /* 1 Jan 2027: Home is the first screen now and says what it is still reading, so the hold leaves as soon as Home is drawn
         (it used to wait, up to 12 s, for the board that sits behind Home). */
      if(home){shellAt=shellAt||now;step('Opening Home\u2026',80);if(now-shellAt>350)done();return;}
      if(board){var s=board.getAttribute('data-cos-board');if(s==='official')return done();step(s==='cameras'?'Reading mHelp\u2026':'Reading cameras\u2026',s==='cameras'?85:60);return;}
      if(shell){shellAt=shellAt||now;step('Reading cameras\u2026',55);if(now-shellAt>2500)done();}
    },150);
  }
})();
