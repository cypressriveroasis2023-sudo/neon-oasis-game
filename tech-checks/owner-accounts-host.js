// The Owner's Create Technician form can be typed in, says why a login was not created, and keeps what was typed.
//
// James, 23 Dec 2026, adding a new Service tech: "It won't let me add him". Nothing had reached the server. Two faults
// in app.js (a protected file), both on the Owner's Technician Accounts page:
//
// 1. Every tap inside the page redrew it. The Owner page's click router (bindOwnerAppRouter) looks for the nearest
//    element with data-owner-route, and the whole Owner view carries one (the page it is on). So a tap on the Full
//    Name box counted as "go to Technician Accounts" and the form was rebuilt empty under the finger, so it could
//    not be filled in by tapping its boxes. No login has been created since 22 Sep.
// 2. Every refusal, and the success line, went to #userMessage, which sits inside a closed <details> nobody sees.
//
// This keeps taps inside the form away from that router, and takes over the form's one button for the signed-in
// Owner: it checks the three things the server checks, says which one is wrong right under the form, sends the same
// request app.js sends, and shows the server's own reason when it refuses. The server still decides everything:
// Owner only, the role, the password length, a username in use.
const AUTH_DOMAIN = 'cameras-on-site.invalid';
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const field = id => document.getElementById(id);
let busy = false;

function say(text, tone) {
  const form = document.querySelector('#ownerRouteView .ownerAppAccountCreate');
  if (!form) return;
  let box = form.querySelector('#ownerAppCreateMessage');
  if (!box) {
    box = document.createElement('div');
    box.id = 'ownerAppCreateMessage';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    form.append(box);
  }
  const line = document.createElement('div');
  line.className = tone;               // the page's own message looks: bad, ok, warn
  line.textContent = text;
  box.replaceChildren(line);
  box.scrollIntoView?.({block: 'nearest'});
}

// Plain words for what the server answers.
function reason(text, username) {
  if (/already|registered|exists|duplicate/i.test(text)) return 'The username ' + username + ' is already in use. Pick another one.';
  if (/owner access/i.test(text)) return 'Only an Owner can add a team member. Sign in as the Owner and try again.';
  if (/invalid session|authentication required|jwt/i.test(text)) return 'Your sign-in ran out. Close Tech Check, open it again, sign in, and try again.';
  return text || 'The login was not created. Check your signal and try again.';
}

async function create(original) {
  const context = window.TechCheckContext;
  const owner = context?.getRole?.() === 'owner' && context.getSession?.()?.user?.id;
  if (!owner || !field('ownerAppNewTechName')) return original();
  if (busy) return;
  const name = field('ownerAppNewTechName').value.trim();
  const username = field('ownerAppNewTechUsername').value.trim().toLowerCase();
  const role = field('ownerAppNewTechRole').value;
  const password = field('ownerAppNewTechPassword').value;
  const problem = !name ? 'Type the full name.'
    : !username ? 'Type a username.'
    : !USERNAME.test(username) ? 'The username needs 3 to 32 characters: letters, numbers, dots, dashes or underscores, with no spaces.'
    : password.length < 8 ? 'The temporary password needs at least 8 characters. This one has ' + password.length + '.'
    : '';
  if (problem) return say(problem, 'bad');        // nothing is sent, nothing typed is lost
  busy = true;
  const button = document.querySelector('#ownerRouteView .ownerAppAccountCreate button');
  if (button) button.disabled = true;
  say('Creating the login for ' + name + '…', 'warn');
  let failure = '';
  try {
    const {data, error} = await context.db.functions.invoke('admin-user-management', {
      body: {action: 'create', full_name: name, email: username + '@' + AUTH_DOMAIN, role, password},
    });
    if (error) {
      // The server's own words are in the answer; the error object only says the call failed.
      let said = '';
      try { said = (await error.context?.json?.())?.error || ''; } catch { /* no readable answer */ }
      failure = reason(said || (/non-2xx/i.test(error.message || '') ? '' : error.message || ''), username);
    } else if (data?.error) failure = reason(String(data.error), username);
  } catch (error) {
    failure = reason(/fetch|network|load failed/i.test(error?.message || '') ? '' : error?.message || '', username);
  }
  busy = false;
  if (button) button.disabled = false;
  if (failure) return say(failure, 'bad');        // the form keeps what was typed
  field('ownerAppNewTechPassword').value = '';
  try { await context.refresh?.(); } catch { /* the list catches up on the next refresh */ }
  await window.ownerAppNavigate?.('accounts');    // redraw the page with the new person in the list
  say(name + ' can now sign in with the username ' + username + ' and the temporary password. Tech Check asks for a new private password at the first sign-in.', 'ok');
}

function install() {
  const original = window.ownerAppCreateTech;
  if (typeof original !== 'function' || original.cosSaysWhy) return;
  const wrapped = () => create(original);
  wrapped.cosSaysWhy = true;
  window.ownerAppCreateTech = wrapped;
}
// A tap inside the form stays in the form. A link inside it that names a page of its own still goes there.
function keepTaps() {
  const view = document.getElementById('ownerRouteView');
  if (!view || view.dataset.cosCreateFormTaps === '1') return;
  view.dataset.cosCreateFormTaps = '1';
  view.addEventListener('click', event => {
    const form = event.target.closest?.('.ownerAppAccountCreate');
    if (!form) return;
    const link = event.target.closest('[data-owner-route]');
    if (link && form.contains(link)) return;
    event.stopPropagation();           // the button's own handler has already run; the page router is further up
  });
}
install();
keepTaps();
// app.js may finish after this file on a slow start; both are looked for again, first thing, on every tap.
if (typeof document !== 'undefined') document.addEventListener('click', () => { install(); keepTaps(); }, true);
