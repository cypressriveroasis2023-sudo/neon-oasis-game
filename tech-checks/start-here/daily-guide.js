// Present the existing daily inventory controls in sequence. The original inputs, draft,
// photos, signature and final submission remain owned by service-daily-report-host.
export function syncDailyGuide(card) {
  const evidence = card?.querySelector('.cos-daily-evidence');
  if (!evidence || evidence.querySelector('[data-sh-daily-head]')) return;
  const steps = [];
  const add = (title, controls, validate) => {
    steps.push({title, controls, validate});
  };
  const addPhotos = (category, subject = () => category) => {
    for (const input of evidence.querySelectorAll('[data-daily-photo]')) {
      const [name, view] = input.dataset.dailyPhoto.split(':');
      if (category !== name) continue;
      const label = input.closest('label');
      const needed = view !== '2';
      const title = () => {
        const equipment = subject();
        if (view === 'front' || view === 'back') return 'Can you photograph the ' + view + ' of ' + equipment + '?';
        if (view === 'tag') return 'Can you photograph the rear unit tag on ' + equipment + '?';
        return view === '2' ? 'Add another photo of ' + equipment + '?' : 'Can you photograph your ' + equipment + '?';
      };
      add(title, [label], () => input.disabled ? 'Wait for the photo to finish saving.'
        : needed && label.querySelector('img')?.hidden ? 'Add this photo to continue.' : '');
    }
  };
  const restock = card.querySelector('.wl-truck-restock-list');
  if (restock) add('Is any replacement stock ready from IT?', [restock]);
  for (const input of card.querySelectorAll('[data-wl-truck-unit-entry], [data-wl-truck-sim-entry]')) {
    const family = input.dataset.wlTruckUnitEntry;
    const slot = input.dataset.wlTruckSimEntry;
    add(family ? 'What is the ' + family + ' unit number?' : 'What is the number on SIM card ' + slot + '?',
      [input.closest('[data-wl-truck-entry-card]')], () => input.value.trim() ? '' : 'Enter the number on the item to continue.');
    addPhotos(family || 'SIM Card ' + slot, () => family ? family + ' ' + input.value.trim() : 'SIM card ' + slot);
  }
  for (const label of card.querySelectorAll('.wl-truck-stock-grid label')) {
    const name = label.querySelector('span')?.firstChild?.textContent.trim();
    const input = label.querySelector('input');
    const labelText = name === 'Recon batteries' ? name : name + ' batteries';
    const minimum = Number.parseInt(label.querySelector('b')?.textContent, 10);
    add('How many ' + labelText + ' do you have?', [label], () => {
      if (!Number.isSafeInteger(input.valueAsNumber) || input.valueAsNumber < 0) return 'Enter the quantity on your truck.';
      return input.valueAsNumber < minimum ? 'Your truck is short. The required count is ' + minimum + '. Restock before completing your check.' : '';
    });
    addPhotos(name);
  }
  const extras = evidence.querySelector('input[multiple]')?.closest('fieldset');
  if (extras) add('Any extra photos to attach?', [extras]);
  const sign = evidence.querySelector('.cos-daily-signoff');
  const submit = card.querySelector('[data-wl-save-truck-inventory]');
  if (!sign || !submit || !steps.length) return;
  const confirm = sign.querySelector('input[type=checkbox]').closest('label');
  const signControls = [...sign.children].filter(part => part !== confirm && part !== sign.lastElementChild);
  add('Can you sign your daily check?', signControls);
  add('Ready to complete your daily check?', [confirm, sign.lastElementChild, submit]);
  const head = document.createElement('section');
  head.dataset.shDailyHead = '';
  const count = document.createElement('small');
  const title = document.createElement('h2'); title.tabIndex = -1;
  head.append(count, title);
  evidence.prepend(head);
  const nav = document.createElement('div'); nav.className = 'sh-daily-nav';
  const back = document.createElement('button'); back.type = 'button'; back.textContent = 'Back';
  const next = document.createElement('button'); next.type = 'button'; next.textContent = 'Next';
  const feedback = document.createElement('p'); feedback.setAttribute('role', 'alert'); feedback.className = 'sh-daily-feedback';
  nav.append(feedback, back, next); card.append(nav);
  const active = new Set();
  const key = 'cos:daily-position:' + card.dataset.dailyEvidenceKey;
  const draftId = evidence.dataset.reportId;
  let index = 0;
  try { const saved = JSON.parse(sessionStorage.getItem(key)); if (saved?.draftId === draftId && Number.isInteger(saved.index) && saved.index >= 0 && saved.index < steps.length) index = saved.index; } catch {}
  function render(focus) {
    for (const el of active) delete el.dataset.shVisible;
    active.clear();
    for (const el of steps[index].controls) {
      for (let it = el; it && it !== card; it = it.parentElement) {
        it.dataset.shVisible = ''; active.add(it);
      }
      el.dataset.shLeaf = '';
    }
    count.textContent = 'Truck inventory · ' + (index + 1) + ' of ' + steps.length;
    const question = steps[index].title; title.textContent = typeof question === 'function' ? question() : question; feedback.textContent = '';
    back.hidden = index === 0; next.hidden = index === steps.length - 1;
    if (focus) { title.focus({preventScroll:true}); head.scrollIntoView({block:'start'}); }
  }
  const move = delta => {
    if (delta > 0) {
      const error = steps[index].validate?.();
      if (error) { feedback.textContent = error; return; }
    }
    index += delta;
    try { sessionStorage.setItem(key, JSON.stringify({draftId,index})); } catch {}
    render(true);
  };
  next.onclick = () => move(1); back.onclick = () => move(-1);
  card.dataset.shDaily = '';
  render(false);
}
