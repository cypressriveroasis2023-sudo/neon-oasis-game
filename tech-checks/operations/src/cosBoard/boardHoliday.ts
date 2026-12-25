// @ts-nocheck
/* Holiday schedule on the unit card (James, 24 Dec 2026: "if the camera im looking at is in the middle of a holiday
   scheudle then there should be an area on the camera card when opened to see it").

   Shown near the top of the card, open, whenever the unit has a holiday going on: switched to 24 hours now, about to be,
   between Christmas and New Year, just back, or still on 24 hours after it should have gone back. It says what the
   customer chose, the window, each camera's state and the normal hours it goes back to. It draws only: the read goes
   through hooks.holiday (Tech Check cos-match-watchful, action "holiday", read only). Nothing here changes a camera. */

export const HOLIDAY_CSS = `
.hol{border:1px solid rgba(74,134,255,.45);background:linear-gradient(180deg,rgba(74,134,255,.12),rgba(10,27,51,.2))}
.hol.t-bad{border-color:rgba(231,76,60,.6);background:linear-gradient(180deg,rgba(231,76,60,.12),rgba(10,27,51,.2))}
.hol .hol-head{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin:2px 0 6px}
.hol .hol-title{font-size:17px;font-weight:800;color:#ffffff;line-height:1.3}
.hol .hol-tag{font-size:12px;font-weight:800;padding:3px 10px;border-radius:999px;background:rgba(127,176,255,.18);color:#bcd6ff;white-space:nowrap}
.hol .hol-tag.on{background:rgba(46,204,113,.18);color:#5fdc93}.hol .hol-tag.warn{background:rgba(242,193,78,.18);color:#f2c14e}.hol .hol-tag.bad{background:rgba(231,76,60,.2);color:#ff8a7d}
.hol .hol-line{margin:3px 0;font-size:14px;line-height:1.45}
.hol .hol-line b{color:#ffffff}
.hol .hol-evidence{display:flex;flex-direction:column;gap:5px;border:1px solid rgba(242,193,78,.5);color:#f2c14e;padding:10px;border-radius:10px;margin:8px 0}.hol .hol-evidence.good{border-color:#5fdc93;color:#9ff0ab}.hol .hol-evidence strong{font-weight:900;font-size:14px}.hol .hol-evidence span,.hol .hol-evidence p,.hol .hol-evidence small{color:inherit;overflow-wrap:anywhere}
.hol .hol-note{margin:3px 0;font-size:13px;opacity:.82;line-height:1.4}
.hol .hol-wins,.hol .hol-cams{list-style:none;margin:8px 0 4px;padding:0;display:grid;gap:4px}
.hol .hol-wins li,.hol .hol-cams li{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;padding:7px 10px;border-radius:9px;background:rgba(255,255,255,.04);font-size:14px}
.hol .hol-wins li.now{background:rgba(74,134,255,.14);outline:1px solid rgba(74,134,255,.4)}
.hol .hol-wins li.done{opacity:.6}
.hol .hol-wins .w-name,.hol .hol-cams .c-name{font-weight:700;color:#ffffff}
.hol .hol-wins .w-when,.hol .hol-cams .c-state{font-variant-numeric:tabular-nums}
.hol .hol-cams .c-state.on{color:#5fdc93}.hol .hol-cams .c-state.off{color:#f2c14e}
.hol .hol-cams .c-why{flex-basis:100%;font-size:12.5px;opacity:.78}
.hol .hol-more{margin:8px 0 2px;font-size:13px}
.hol .hol-more>summary{cursor:pointer;font-weight:700}
.hol .hol-more ul{list-style:none;margin:6px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:2px 12px;font-variant-numeric:tabular-nums}
.hol .hol-go{margin-top:8px;padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.22);background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer;min-height:44px}
@media (max-width:560px){ .hol .hol-go{width:100%} .hol .hol-title{font-size:16px} }
`;

const TZ = 'America/Chicago';
export const holWhen = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('en-US', {timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}); };
const holClock = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('en-US', {timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}); };

/* The words for one holiday answer: a title, a tag, the lines under it. Pure (tested in holiday-card.test.mjs). */
export function holidayWords(x){
  const cur = x.current !== null ? x.windows[x.current] : null, next = x.next !== null ? x.windows[x.next] : null;
  const last = [...x.windows].reverse().find(w => w.done) || null;
  const name = x.name || 'holiday';
  const back = w => 'Goes back to its normal hours ' + holWhen(w.endAt) + '. COS puts the cameras back on Watchful\'s normal hours by itself.';
  const lines = [];
  let title, tag, tone = '';
  switch(x.state){
    case 'on': title = 'On the ' + name + ' holiday schedule'; tag = {text: '24 hours now', tone: 'on'};
      if(cur) lines.push({b: (cur.name || 'Holiday') + ':', text: ' monitored 24 hours since ' + holWhen(cur.startAt) + '.'});
      if(cur) lines.push({text: back(cur)}); break;
    case 'starting': title = 'Switching to the ' + name + ' holiday schedule'; tag = {text: 'Starting', tone: 'warn'};
      if(cur) lines.push({text: 'COS switches the cameras to 24 hours by itself about now (' + holWhen(cur.startAt) + ').'});
      if(cur) lines.push({text: back(cur)}); break;
    case 'due': title = 'Should be on the ' + name + ' holiday schedule'; tag = {text: 'Not switched', tone: 'bad'}; tone = 'bad';
      lines.push({text: 'The customer is closed' + (cur ? ' since ' + holWhen(cur.startAt) : '') + ', but COS has not switched these cameras to 24 hours. The holiday job tries again every 30 minutes; the reason is under each camera.'}); break;
    case 'ending': title = 'Going back to normal hours'; tag = {text: 'Ending', tone: 'warn'};
      if(last) lines.push({text: 'The ' + (last.name || 'holiday') + ' window ended ' + holWhen(last.endAt) + '. COS is putting the cameras back on Watchful\'s normal hours now.'}); break;
    case 'late': title = 'Still on the ' + name + ' 24-hour plan'; tag = {text: 'Late going back', tone: 'bad'}; tone = 'bad';
      lines.push({text: (last ? 'It was due back ' + holWhen(last.endAt) + '. ' : '') + 'The holiday job keeps trying. If it stays, press Put back to normal now for this site on the Holiday calendar.'}); break;
    case 'soon': title = (next ? next.name : name) + ' holiday schedule starts ' + (next ? holWhen(next.startAt) : 'soon'); tag = {text: 'Coming up', tone: ''};
      lines.push({text: 'The customer is closed then. COS switches the cameras to 24 hours by itself and back after.'}); break;
    case 'between': title = 'Normal hours between holidays'; tag = {text: 'Back to normal', tone: 'on'};
      if(last) lines.push({text: (last.name || 'Holiday') + ' ended ' + holWhen(last.endAt) + '.'});
      if(next) lines.push({b: 'Next:', text: ' ' + next.name + ', 24 hours from ' + holWhen(next.startAt) + ' to ' + holWhen(next.endAt) + '.'}); break;
    case 'back': title = 'Back to normal hours'; tag = {text: 'Back to normal', tone: 'on'};
      if(last) lines.push({text: 'The ' + name + ' holiday schedule ended ' + holWhen(last.endAt) + '.'}); break;
    case 'hand': title = 'On the ' + name + ' holiday schedule'; tag = {text: 'Watchful 24 hours', tone: 'on'};
      lines.push({text: 'Watchful switches this site by itself. IT sets these cameras to 24 hours by hand' + (cur ? ' until ' + holWhen(cur.endAt) : '') + ', and back after.'}); break;
    default: title = name; tag = null;
  }
  if(x.choiceText) lines.unshift({b: 'Customer:', text: ' ' + x.choiceText + (x.site ? ' · ' + x.site : '')});
  if(x.paused && !x.hand) lines.push({note: true, text: 'Match Watchful leaves these cameras alone until then, so the site stays covered.'});
  if(x.practice) lines.unshift({note: true, text: 'Practice run on the test site. No customer is involved.'});
  return {title, tag, tone, lines};
}
/* One camera's line. */
export function holidayCamera(c, state){
  if(c.on) return {text: '24 hours' + (c.checkedAt ? ' · checked ' + holClock(c.checkedAt) : '') + (c.verified === false ? ' · not read back' : ''), tone: c.verified === true ? 'on' : 'off', why: c.verified === false ? 'The camera did not read back the 24-hour plan.' : null};
  if(c.backAt) return {text: 'Normal hours · back ' + holClock(c.backAt), tone: '', why: null};
  const why = c.error || (c.last && !/verified|already_in_place/.test(c.last.outcome) ? c.last.detail || c.last.outcome : null);
  return {text: state === 'due' || state === 'starting' ? 'Not switched yet' : 'Normal hours', tone: state === 'due' ? 'off' : '', why: state === 'due' ? why : null};
}

export function makeHoliday(dep){
  const {h} = dep;
  const ST = new Map();
  const FRESH_MS = 60_000;
  const state = v => { if(!ST.has(v.k)) ST.set(v.k, {el: null, data: undefined, at: 0, loading: false}); return ST.get(v.k); };
  function area(v){
    if(!dep.hooks?.holiday || v.mhOnly) return null;
    const d = state(v);
    if(!d.el) d.el = h('section', {class: 'box hol', id: 'cardHoliday', 'aria-live': 'polite', hidden: true});
    if(Date.now() - d.at > FRESH_MS && !d.loading) load(v, d);
    draw(v, d);
    return d.el;
  }
  async function load(v, d){
    d.loading = true;
    try{
      const r = await dep.hooks.holiday(v.k);
      if(r && r.ok){ d.data = r.data; d.at = Date.now(); }
      else if(r && (r.status === 401 || r.status === 403)){ d.data = null; d.at = Date.now() + 3600_000; }
    }catch(_){ /* the card works without it */ }
    finally{ d.loading = false; draw(v, d); dep.onRead?.(v); }
  }
  function draw(v, d){
    const x = d.data;
    if(!x){ d.el.hidden = true; d.el.replaceChildren(); return; }
    const w = holidayWords(x);
    d.el.hidden = false;
    d.el.className = 'box hol' + (w.tone ? ' t-' + w.tone : '');
    const cv=x.coverage;
    const VERIFIED=cv?.complete && cv.targets.length>0 && cv.targets.every(t=>t.state==='verified') && !cv.unknown.length && !cv.manual.length;
    if(x.state==='on' && !VERIFIED){w.title='Holiday schedule needs verification';w.tag={text:'Readback incomplete',tone:'warn'};}
    if((x.state==='back'||x.state==='between') && !(cv?.complete && cv.targets.length>0 && cv.targets.every(t=>t.state==='restored') && !cv.unknown.length && !cv.manual.length)){w.title='Normal schedule needs verification';w.tag={text:'Restoration unverified',tone:'warn'};}
    const kids = [h('h3', {text: 'Holiday schedule'}),
      h('div', {class: 'hol-head'}, h('span', {class: 'hol-title', text: w.title}), w.tag ? h('span', {class: 'hol-tag ' + (w.tag.tone || ''), text: w.tag.text}) : null)];
    if(cv){
      const count=cv.targets.filter(t=>t.state==='verified').length;
      const good=cv.complete && cv.targets.length && count===cv.targets.length && !cv.unknown.length && !cv.manual.length;
      kids.push(h('div',{class:'hol-evidence '+(good?'good':'warn')},
        h('strong',{text:good?'✓ CAMERAS CHANGED & VERIFIED':cv.phase==='ended'?'RESTORATION STATUS':cv.phase==='future'?'SCHEDULED · NOT STARTED':'VERIFICATION INCOMPLETE'}),
        h('span',{text:count+' of '+cv.targets.length+' known channels verified matching'}),
        h('strong',{text:cv.watchful.matched?'✓ MATCHES WATCHFUL HOLIDAY WINDOW':'WATCHFUL MATCH NOT VERIFIED'}),
        h('span',{text:cv.watchful.at?'Watchful read: '+holWhen(cv.watchful.at):cv.watchful.reason}),
        ...cv.targets.map(t=>h('p',{class:'hol-line',text:t.name+' · '+t.state+' · '+t.reason+(t.verified_at?' · Camera readback '+holWhen(t.verified_at):'')+(t.restored_at?' · Restoration '+holWhen(t.restored_at):'')})),
        ...cv.unknown.map(u=>h('p',{class:'hol-line',text:u.unit+' · '+u.reason})),
        ...cv.manual.map(u=>h('p',{class:'hol-line',text:u+' · IT sets by hand; camera readback unverified'})),
        h('small',{text:'Saved schedule evidence, not live video or playback.'})));
    }else kids.push(h('div',{class:'hol-evidence warn'},h('strong',{text:'EXACT WINDOW MATCH NOT VERIFIED'}),h('small',{text:'Saved plan rows alone do not prove the current holiday window.'})));
    for(const l of w.lines) kids.push(h('p', {class: l.note ? 'hol-note' : 'hol-line'}, l.b ? h('b', {text: l.b}) : null, l.text));
    if(x.windows.length) kids.push(h('ul', {class: 'hol-wins', 'aria-label': 'Holiday windows'}, ...x.windows.map((win, i) =>
      h('li', {class: i === x.current ? 'now' : win.done ? 'done' : null},
        h('span', {class: 'w-name', text: win.name}), h('span', {class: 'w-when', text: holWhen(win.startAt) + ' – ' + holWhen(win.endAt)}),
        h('span', {class: 'hol-tag ' + (i === x.current ? 'on' : ''), text: i === x.current ? 'Now' : win.done ? 'Done' : i === x.next ? 'Next' : 'Later'})))));
    if(!cv && x.cameras.length) kids.push(h('ul', {class: 'hol-cams', 'aria-label': 'Cameras on this holiday'}, ...x.cameras.map(c => {
      const s = holidayCamera(c, x.state); if(s.tone==='on') s.tone='off';
      return h('li', null, h('span', {class: 'c-name', text: c.name}), h('span', {class: 'c-state ' + s.tone, text: s.text}), s.why ? h('span', {class: 'c-why', text: s.why}) : null);
    })));
    if(x.others) kids.push(h('p', {class: 'hol-note', text: x.others + ' other camera' + (x.others === 1 ? '' : 's') + ' on this unit keep their normal hours.'}));
    const more = [];
    if(x.normal?.length) more.push(h('p', {class: 'hol-note', text: 'Normal hours it goes back to (Watchful' + (x.watchful ? ', ' + x.watchful : '') + '):'}), h('ul', null, ...x.normal.map(t => h('li', {text: t}))));
    if(x.entries.length) more.push(h('p', {class: 'hol-note', text: 'On the Watchful calendar: ' + x.entries.map(e => e.name.replace(/^COS Holiday - /, '')).join(', ') + '.'}));
    if(x.answeredAt) more.push(h('p', {class: 'hol-note', text: 'Customer answered ' + holWhen(x.answeredAt) + (x.answeredBy ? ' (' + x.answeredBy.replace(/_/g, ' ') + ')' : '') + '.'}));
    if(more.length) kids.push(h('details', {class: 'hol-more'}, h('summary', null, 'Normal hours and Watchful'), ...more));
    if(dep.onScreen) kids.push(h('button', {class: 'hol-go', type: 'button', onclick: () => dep.onScreen('Holidays')}, 'Open the Holiday calendar'));
    d.el.replaceChildren(...kids);
  }
  return {area, get: v => ST.get(v.k)?.data ?? null};
}
