// Audit actual rendered styles. Transparent ancestors are composited before
// calculating WCAG text contrast; disabled controls and hidden text are excluded.
export async function auditDarkPresentation(root) {
  return root.evaluate(scope => {
    const rgb = value => (value.match(/[\d.]+/g) || []).map(Number);
    const blend = (a, b) => {
      const alpha = a[3] ?? 1;
      return a.slice(0, 3).map((v, i) => v * alpha + b[i] * (1 - alpha));
    };
    const luminance = color => color.slice(0, 3).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const background = element => {
      const chain = [];
      for (let node = element; node; node = node.parentElement) chain.unshift(node);
      return chain.reduce((base, node) => blend(rgb(getComputedStyle(node).backgroundColor), base), [11, 17, 28]);
    };
    const failures = [];
    let checked = 0;
    for (const element of scope.querySelectorAll('*')) {
      const style = getComputedStyle(element);
      if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || element.closest(':disabled,[aria-disabled=true]')) continue;
      const bounds = element.getBoundingClientRect();
      if (!bounds.width || !bounds.height) continue;
      const ownText = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent.trim()).filter(Boolean).join(' ');
      const text = ownText || (element.matches('input,textarea') ? element.value || element.placeholder : '');
      if (!text) continue;
      let bg = background(element);
      const ratio = color => {
        const fg = blend(rgb(style.color), color);
        const [a,b] = [luminance(fg),luminance(color)].sort((x,y)=>y-x);
        return (a+.05)/(b+.05);
      };
      let contrast = ratio(bg);
      // Holiday's approved solid gold gradient (#942) has a transparent
      // background-color. Read the actual rendered image and audit the
      // least-contrast stop, not the black page behind the button. All three
      // opaque stops are channel-wise monotonic, so luminance is monotonic
      // across each transition. If foreground luminance lies between their
      // endpoints, a stop-to-stop transition can have contrast 1:1.
      // Other backgrounds still take the original audit path, and a changed
      // gradient is not treated as the approved gold surface.
      const gold='linear-gradient(rgb(240, 220, 174) 0%, rgb(216, 191, 138) 55%, rgb(185, 154, 92) 100%)';
      if (element.matches('button.hcal-gold') && style.backgroundImage.replace(/^linear-gradient\(180deg, /,'linear-gradient(')===gold && (rgb(style.color)[3]??1)===1) {
        const stops=[[240,220,174],[216,191,138],[185,154,92]];
        bg=stops.reduce((worst,stop)=>ratio(stop)<ratio(worst)?stop:worst);
        contrast=ratio(bg);
        const foreground=luminance(rgb(style.color));
        if(foreground>=luminance(stops[2])&&foreground<=luminance(stops[0]))contrast=1;
      }
      const large = parseFloat(style.fontSize) >= 24 || parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700;
      checked++;
      if (element.matches('input:not([type=checkbox]):not([type=radio]),select,textarea')) {
        const border = blend(rgb(style.borderTopColor), bg);
        const [light, dark] = [luminance(border), luminance(bg)].sort((x, y) => y - x);
        const boundary = (light + .05) / (dark + .05);
        if (boundary + .01 < 3) failures.push({ element: element.tagName.toLowerCase(), text: text.slice(0, 90), boundaryContrast: +boundary.toFixed(2) });
      }
      if (contrast + .01 < (large ? 3 : 4.5)) failures.push({ element: element.tagName.toLowerCase() + '.' + String(element.className).replaceAll(' ', '.'), text: text.slice(0, 90), color: style.color, background: bg.map(Math.round).join(','), contrast: +contrast.toFixed(2) });
    }
    return { checked, failures };
  });
}
