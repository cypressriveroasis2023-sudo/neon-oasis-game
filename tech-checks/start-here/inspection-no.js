// Keeps every NO a Service tech taps on the morning inspection, and the manager is told (James, 29 Dec 2026).
// It only listens: the inspection screen, its rules and what it sends are unchanged. A NO tapped with no signal
// waits on this phone and goes when the signal is back.
const KEY = 'cos.inspectionNo.v1';
const day = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago'}).format(new Date());
const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v?.day === day() ? v : {day: day(), no: [], queue: []}; } catch { return {day: day(), no: [], queue: []}; } };
let memory = null;
const state = () => (memory?.day === day() ? memory : (memory = read()));
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch {} };

let sending = false;
async function flush() {
  const context = window.TechCheckContext, id = context?.getSession?.()?.user?.id;
  if (sending || !id || context.getRole() !== 'service') return;
  sending = true;
  try {
    const s = state();
    while (s.queue.length) {
      const next = s.queue[0];
      if (next.who === id) {
        const {error} = await context.db.rpc('inspection_no_v1', {p_item: next.item, p_said_no: next.no});
        if (error && error.code !== 'PGRST202') break;
      }
      s.queue.shift(); keep();
    }
  } catch {} finally { sending = false; }
}

// Unit tests load the home without a page.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('click', e => {
    const answer = e.target.closest?.('#wlInspection [data-wl-answer]');
    if (!answer) return;
    const item = document.querySelector('#wlInspection .qtext')?.textContent.trim(), who = window.TechCheckContext?.getSession?.()?.user?.id;
    if (!item || !who) return;
    const s = state(), no = answer.dataset.wlAnswer === 'fail', mark = who + '|' + item;
    if (no === s.no.includes(mark)) return; // the same answer again, or a plain YES
    s.no = no ? [...s.no, mark] : s.no.filter(m => m !== mark);
    s.queue.push({who, item, no}); keep(); flush();
  }, true);
  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) flush(); });
}
