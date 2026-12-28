// Present the existing daily inventory controls in sequence. The original inputs, draft,
// photos, signature and final submission remain owned by service-daily-report-host.
export function syncDailyGuide(card) {
  const evidence = card?.querySelector('.cos-daily-evidence');
  // The app draws "Loading", an error or "inspection first" into this same card. Without the questions the one-at-a-time rule
  // has to be off, or it hides those words too and the phone shows a blank page (28 Dec 2026: "phone froze up").
  if (card && !evidence && 'shDaily' in card.dataset) delete card.dataset.shDaily;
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
  // Units that are not on the truck list yet, above the last tick (start-here/truck-check.js).
  const fixes = card.querySelector(':scope > [data-sh-unit-fixes]');
  add('Ready to complete your daily check?', [confirm, sign.lastElementChild, ...(fixes ? [fixes] : []), submit]);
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
  let index = 0, kept = false;
  try { const saved = JSON.parse(localStorage.getItem(key) || sessionStorage.getItem(key)); if (saved?.draftId === draftId && Number.isInteger(saved.index) && saved.index >= 0 && saved.index < steps.length) { index = saved.index; kept = true; } } catch {}
  // The app was closed and opened again: go on at the first question that still needs something, not back at question 1.
  if (!kept && evidence.querySelector('img:not([hidden])[src]')) {
    const left = steps.findIndex(s => s.validate?.());
    index = left < 0 ? steps.length - 2 : left;
  }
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
    try { localStorage.setItem(key, JSON.stringify({draftId,index})); } catch {}
    render(true);
  };
  next.onclick = () => move(1); back.onclick = () => move(-1);
  card.dataset.shDaily = '';
  render(false);
}

// The legacy safety check draws the same item in its progress header and answer
// card. On a phone the heading belongs with the Yes / No buttons.
const inspectionQuestions = {
  'Fuel level sufficient for today’s route': 'Do you have enough fuel for today’s route?',
  'Tires appear safe and properly inflated': 'Do the truck tires look safe and properly inflated?',
  'Headlights / signals / brake lights working': 'Are the headlights, turn signals and brake lights working?',
  'Windshield and mirrors are safe and clear': 'Are the windshield and mirrors safe and clear?',
  'No visible fluid leaks': 'Is the truck free of visible fluid leaks?',
  'Required tools and service supplies onboard': 'Are the required tools and service supplies on board?',
  'Ladders / cargo / equipment secured': 'Are the ladders, cargo and equipment secured?',
  'Truck cab and bed organized': 'Are the truck cab and bed organized?',
  'Trailer tires appear safe and properly inflated': 'Do the trailer tires look safe and properly inflated?',
  'Hitch / coupler fully secured': 'Are the hitch and coupler fully secured?',
  'Safety chains attached correctly': 'Are the safety chains attached correctly?',
  'Trailer plug connected; lights and signals working': 'Is the trailer plug connected, with its lights and signals working?',
  'Jack / supports secured for travel': 'Are the jack and supports secured for travel?',
  'Load balanced and equipment tied down': 'Is the load balanced and the equipment tied down?',
  'No visible structural damage or unsafe condition': 'Is the trailer free of visible structural damage or unsafe conditions?',
  // Hino truck (flatbed with the Donkey forklift); labels from hinoLabels in technician-wizard-owner-dashboard-v5.js.
  'HINO TRUCK: Tires appear safe and properly inflated': 'Do the Hino truck tires look safe and properly inflated?',
  'HINO TRUCK: Headlights, turn signals and brake lights working': 'Are the Hino truck headlights, turn signals and brake lights working?',
  'HINO TRUCK: Windshield and mirrors safe and clear': 'Are the Hino truck windshield and mirrors safe and clear?',
  'HINO TRUCK: No visible fluid leaks under the truck': 'Is the Hino truck free of visible fluid leaks?',
  'HINO TRUCK: Fuel level enough for today\'s route': 'Does the Hino truck have enough fuel for today’s route?',
  'FLATBED: Load strapped or chained down': 'Is the load on the flatbed strapped or chained down?',
  'FLATBED: Load balanced, nothing loose': 'Is the flatbed load balanced, with nothing loose?',
  'FLATBED: No body or flatbed damage or unsafe condition': 'Is the truck body and flatbed free of damage or unsafe conditions?',
  'DONKEY FORKLIFT: Locked on its mount for travel': 'Is the Donkey forklift locked on its mount for travel?',
  'DONKEY FORKLIFT: Tires safe, no cuts or flats': 'Do the forklift tires look safe, with no cuts or flats?',
  'DONKEY FORKLIFT: Forks, mast and chains not cracked or bent': 'Are the forklift forks, mast and chains free of cracks and bends?',
  'DONKEY FORKLIFT: No leaks, fuel and fluid levels OK': 'Is the forklift free of leaks, with fuel and fluids at the right level?',
  'DONKEY FORKLIFT: Horn, lights and backup alarm working': 'Are the forklift horn, lights and backup alarm working?',
  'DONKEY FORKLIFT: Brakes, steering, lift and tilt working': 'Do the forklift brakes, steering, lift and tilt work?'
};
export function syncInspectionQuestion(card, enabled) {
  const options = card?.querySelector('.wl-question .wl-options');
  if (!options) return;
  const existing = card.querySelector('.sh-inspection-question');
  if (!enabled) {
    if (!existing) return;
    existing.remove();
    options.removeAttribute('role');
    options.removeAttribute('aria-labelledby');
    return;
  }
  if (existing) return;
  const item = card.querySelector('.wl-head h2')?.textContent.trim();
  if (!item) return;
  const heading = document.createElement('h2');
  heading.className = 'sh-inspection-question';
  heading.id = 'sh-inspection-question';
  heading.textContent = inspectionQuestions[item] || item;
  options.before(heading);
  options.setAttribute('role', 'group');
  options.setAttribute('aria-labelledby', heading.id);
}
