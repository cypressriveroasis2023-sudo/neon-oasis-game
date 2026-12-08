// Display the signed-in Owner's existing assignment form a question at a time.
// Keep its controls mounted so the existing draft, routing and submit handlers keep their state.
export function guideManagerAssignment(form) {
  const grid = form?.querySelector('.owner-assign-command-grid');
  if (!grid || grid.querySelector('.manager-assign-prompt')) return;
  const media = matchMedia('(max-width: 767px)');
  const prompt = document.createElement('section');
  prompt.className = 'manager-assign-prompt';
  const heading = document.createElement('h2');
  heading.tabIndex = -1;
  const choices = document.createElement('div');
  const controls = document.createElement('div');
  controls.className = 'manager-assign-controls';
  const note = document.createElement('p');
  note.setAttribute('role','alert');
  prompt.append(heading, choices);
  grid.prepend(prompt);
  grid.append(note, controls);
  note.className = 'manager-assign-note';
  function button(label, click) {
    const node = document.createElement('button');
    node.type = 'button'; node.className = 'mini'; node.textContent = label;
    node.addEventListener('click', click);
    return node;
  }
  const questions = [
    ['What kind of work is this?', '.owner-simple-pills'],
    ['Which mHelp reference is this for?', '#ownerAssignTicket', true],
    ['Which customer or site?', '#ownerAssignSite'],
    ['What should the technician do?', '#ownerAssignDescription', true],
    ['Any note for the technician?', '#ownerAssignNotes'],
    ['Which date?', '#ownerAssignDate', true],
    ['What time, if scheduled?', '#ownerAssignTime'],
    ['Which unit numbers, if known?', '#ownerAssignUnitNumbers'],
    ['Which stand or pole numbers, if any?', '#ownerAssignStandNumbers'],
    ['Which equipment or parts does this check need?', 'equipment'],
    ['Who should receive the assignment?', 'tech'],
    ['Create this assignment?', 'review']
  ];
  let index = 0, quantity = null;
  // Unmarked siblings remain in the form but do not cover this question.
  function reveal(node) {
    if (!node) return;
    node.classList.add('manager-assign-visible');
    for (let p = node.parentElement; p && p !== grid.parentElement; p = p.parentElement) {
      p.classList.add('manager-assign-path','manager-assign-visible');
    }
  }
  function go(next) { index = next; quantity = null; paint(); heading.focus(); }
  function paint() {
    grid.querySelectorAll('.manager-assign-path,.manager-assign-visible').forEach(n => n.classList.remove('manager-assign-path','manager-assign-visible'));
    grid.classList.toggle('manager-assign-active', media.matches);
    note.textContent = ''; choices.replaceChildren(); controls.replaceChildren();
    if (!media.matches) { grid.classList.remove('manager-assign-path','manager-assign-visible'); return; }
    const [title, selector, required] = questions[index];
    const node = ['equipment','tech','review'].includes(selector) ? null : grid.querySelector(selector);
    heading.textContent = title;
    for (const el of [prompt, note, controls]) reveal(el);
    if (selector === 'equipment') {
      const items = [...grid.querySelectorAll('[data-owner-equipment-qty], .wl-parts-grid input')];
      if (quantity && items.includes(quantity)) {
        const label = quantity.closest('label');
        heading.textContent = 'How many ' + (label.querySelector('span')?.textContent || 'items') + '?';
        reveal(label);
        controls.append(button('Done with this item', () => {
          if (!quantity.reportValidity()) return;
          quantity = null; paint(); heading.focus();
        }));
      } else {
        for (const input of items) {
          const name = input.closest('label')?.querySelector('span')?.textContent || input.dataset.label;
          choices.append(button(name + (Number(input.value) ? ' · ' + input.value : ''), () => {
            quantity = input; paint(); heading.focus();
          }));
        }
      }
    } else if (selector === 'tech') {
      ['#ownerAutoFlowCard','#ownerAssignedTechPills','.wl-tech-add-row','#ownerAssignTechHint'].forEach(s => reveal(grid.querySelector(s)));
    } else if (selector === 'review') {
      ['#ownerAIReviewBox','[data-wl-owner-assign]'].forEach(s => reveal(grid.querySelector(s)));
    } else reveal(node?.matches('input') ? node.parentElement : node);
    if (index > 0) controls.prepend(button('Back', () => {
      if (quantity) { quantity = null; paint(); heading.focus(); }
      else go(index - 1);
    }));
    if (!quantity && index < questions.length - 1) {
      controls.append(button('Next', () => {
        if (required && !String(node?.value || '').trim()) { note.textContent = 'Enter an answer to continue.'; node?.focus(); return; }
        if (node?.reportValidity && !node.reportValidity()) return;
        go(index + 1);
      }));
    }
  }
  paint();
  // The original save re-enables this button on success and failure. Only success
  // clears both required inputs. Follow that confirmed reset without invoking submit.
  const submit = grid.querySelector('[data-wl-owner-assign]');
  const ticket = grid.querySelector('#ownerAssignTicket');
  const description = grid.querySelector('#ownerAssignDescription');
  if (submit && ticket && description) {
    let submitted = false;
    submit.addEventListener('click', () => { submitted = Boolean(ticket.value.trim() && description.value.trim()); });
    const settled = new MutationObserver(changes => {
      if (!submitted || submit.disabled || !changes.some(change => change.oldValue !== null)) return;
      submitted = false;
      if (!ticket.value && !description.value) go(0);
    });
    settled.observe(submit, {attributes:true, attributeOldValue:true, attributeFilter:['disabled']});
  }
  const resized = () => { if (grid.isConnected) paint(); else media.removeEventListener('change', resized); };
  media.addEventListener('change', resized);
}
