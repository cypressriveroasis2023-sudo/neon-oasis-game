// Text a tech (James Martin, 30 Dec 2026: "He needs to get texted when ever we need to do it and we need to be able to text
// the techs also so they are getting what we need"). One sheet, opened from the board (Shelf and Manager tabs) and from the
// manager's phone. It lists the techs Tech Check has a phone for, takes a message and sends it through cos-tech-text, from
// the office line. Owner and IT only (the server checks). Nothing is kept on the phone.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-tech-text';
import {TECH_TEXT_MAX, TECH_TEXT_MAX_SEGMENTS, inspectTechText, senderFirstName} from '../../supabase/functions/cos-tech-text/smsPolicy.ts';
export {TECH_TEXT_MAX};

export type TextPerson = {id: string; name: string; role: string; last4: string};
export type TextPeople = {ok: true; me: string; ownerText?: boolean; ownersNeedingPhone?: Array<{id: string; name: string}>; people: TextPerson[]; recent: Array<{to: string; by: string; at: string; status: string}>} | {ok: false; message: string};
export type TextResult = {ok: boolean; message: string; results: Array<{name: string; sent: boolean; why?: string}>};
export type TechTextOpen = {to?: string[]; toUsername?: string; text?: string; title?: string};

const s = (v: unknown, n = 200) => typeof v === 'string' ? v.slice(0, n) : '';
async function call(body: unknown, fetcher: typeof fetch, token?: string | null): Promise<{status: number; json: any}> {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const r = await fetcher(URL_, {method: 'POST', cache: 'no-store', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  return {status: r.status, json: await r.json().catch(() => null)};
}

export async function readTextPeople(fetcher: typeof fetch = fetch, token?: string | null): Promise<TextPeople> {
  try {
    const {status, json} = await call({action: 'people'}, fetcher, token);
    if (status !== 200 || json?.ok !== true || !Array.isArray(json.people)) return {ok: false, message: s(json?.error) || 'COS could not read who can be texted (' + status + ').'};
    const people = json.people.map((p: any) => ({id: s(p?.id, 40), name: s(p?.name, 60), role: s(p?.role, 20), last4: s(p?.last4, 4)}))
      .filter((p: TextPerson) => /^[0-9a-f-]{36}$/i.test(p.id) && p.name &&
        (p.role==='it'||p.role==='service'||(json.ownerText===true&&p.role==='owner')));
    const recent = Array.isArray(json.recent) ? json.recent.map((r: any) => ({to: s(r?.to, 60), by: s(r?.by, 60), at: s(r?.at, 40), status: s(r?.status, 40)})) : [];
    const ownerText = json.ownerText === true;
    const ownersNeedingPhone = ownerText && Array.isArray(json.ownersNeedingPhone)
      ? json.ownersNeedingPhone.map((p:any)=>({id:s(p?.id,40),name:s(p?.name,60)}))
        .filter((p:{id:string;name:string})=>/^[0-9a-f-]{36}$/i.test(p.id)&&p.name) : [];
    return {ok: true, me: s(json.me, 60), ownerText, ownersNeedingPhone, people, recent};
  } catch { return {ok: false, message: 'COS could not read who can be texted. Check your connection.'}; }
}

export const textPersonRole = (role:string) => role==='owner' ? 'Owner' : role==='it' ? 'IT' : 'Service';
export function ownerCellNumber(value:string): string | null {
  if (!/^[+0-9(). -]+$/.test(value.trim())) return null;
  const digits=value.replace(/\D/g,'');
  const full=digits.length===10?'1'+digits:digits;
  return /^1[2-9][0-9]{2}[2-9][0-9]{6}$/.test(full)?'+'+full:null;
}
export async function enrollOwnerPhone(to:string, phone:string, fetcher:typeof fetch=fetch, token?:string|null):
  Promise<{ok:true;last4:string}|{ok:false;message:string}> {
  const valid=ownerCellNumber(phone);
  if (!valid || !/^[0-9a-f-]{36}$/i.test(to)) return {ok:false,message:'Select an Owner and type a valid US cell number.'};
  try {
    const {status,json}=await call({action:'enroll_owner',to,phone:valid},fetcher,token);
    return status===200&&json?.ok===true&&json.saved===true&&json.last4===valid.slice(-4)
      ? {ok:true,last4:json.last4}
      : {ok:false,message:s(json?.error)||'Phone not confirmed saved. Read the contact list before trying again.'};
  } catch {
    return {ok:false,message:'Phone not confirmed saved. Read the contact list before trying again.'};
  }
}

export async function sendTechText(to: string[], text: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<TextResult> {
  const words = text.trim();
  if (!to.length || !words) return {ok: false, message: 'Pick at least one tech and type a message.', results: []};
  const budget = inspectTechText(words, '');
  if (!budget.ok) return {ok: false, message: budget.reason, results: []};
  try {
    const {status, json} = await call({action: 'send', to, text: words}, fetcher, token);
    const results = Array.isArray(json?.results) ? json.results.map((r: any) => ({name: s(r?.name, 60), sent: r?.sent === true, why: s(r?.why) || undefined})) : [];
    if (status !== 200) return {ok: false, message: s(json?.error) || 'Not sent (' + status + '). Try again.', results};
    const sent = results.filter((r: {sent: boolean}) => r.sent).map((r: {name: string}) => r.name);
    return {ok: sent.length > 0, results, message: sent.length ? 'Texted ' + sent.join(', ') + '.' : 'Nothing was sent.'};
  } catch { return {ok: false, message: 'Not sent. Check your connection and try again.', results: []}; }
}

/** Ready-made messages for the jobs that come up every day. */
export const TECH_TEXT_PICKS: Array<{label: string; text: string; for: 'it' | 'service' | 'any'}> = [
  {label: 'Shelf is low', for: 'it', text: 'The shelf is low. Please test units onto the shelf today (Tech Check, Shelf stock, + Add). Pick any that are free in the shop.'},
  {label: 'Check in a return', for: 'it', text: 'A unit is waiting to be checked in. Please open Tech Check and check in the return.'},
  {label: 'Sign for your unit', for: 'service', text: 'A unit is waiting for you in Tech Check. Please open it and sign for it before you leave.'},
  {label: 'Finish your truck check', for: 'service', text: 'Your truck inspection and stock count are not in yet. Please finish them in Tech Check before you leave the shop.'},
  {label: 'Call the office', for: 'any', text: 'Please call the office when you can.'},
];

const CSS = `
.ttx-back{position:fixed;inset:0;z-index:9500;background:rgba(7,6,6,.72);display:flex;align-items:flex-end;justify-content:center;font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.ttx{background:#131211;color:#fff;border:1px solid rgba(212,175,55,.45);border-radius:18px 18px 0 0;width:100%;max-width:560px;max-height:92vh;overflow:auto;padding:18px 18px calc(18px + env(safe-area-inset-bottom));box-shadow:0 0 0 1px rgba(227,38,45,.25),0 -10px 40px rgba(0,0,0,.5)}
@media(min-width:700px){.ttx-back{align-items:center}.ttx{border-radius:18px}}
.ttx h2{margin:0 0 4px;font-size:20px}.ttx p{margin:0 0 12px;color:#e0ddd7}
.ttx-close{float:right;background:none;border:1px solid #8a6d1b;color:#fff;border-radius:999px;width:36px;height:36px;font-size:20px;line-height:1;cursor:pointer}
.ttx-label{display:block;font-weight:600;margin:14px 0 6px}
.ttx-people{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.ttx-person{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;background:#1c1b19;color:#fff;border:2px solid #4d4631;border-radius:12px;padding:10px 12px;cursor:pointer;min-height:56px}
.ttx-person small{color:#c5bfb2}.ttx-person[aria-pressed=true]{border-color:#f2d680;background:#a88420;box-shadow:0 0 0 2px rgba(242,214,128,.35)}
.ttx-picks{display:flex;flex-wrap:wrap;gap:6px}
.ttx-pick{background:#0c0c0b;color:#f4f0e2;border:1px solid #8a6d1b;border-radius:999px;padding:7px 12px;cursor:pointer;font-size:14px}
.ttx textarea{width:100%;box-sizing:border-box;min-height:110px;background:#0c0c0b;color:#fff;border:1px solid #b8962e;border-radius:12px;padding:10px 12px;font:inherit;resize:vertical}
.ttx-count{text-align:right;color:#c5bfb2;font-size:13px;margin-top:4px}.ttx-count.over{color:#ff8a8f}
.ttx-send{display:block;width:100%;margin-top:14px;background:linear-gradient(180deg,#f2d680,#d4af37 55%,#a88420) #d4af37;color:#0a0a0a;border:0;border-radius:12px;padding:14px;font-size:17px;font-weight:700;cursor:pointer}
.ttx-send:disabled{opacity:.5;cursor:default}
.ttx-say{margin-top:12px;padding:10px 12px;border-radius:10px;background:#1c1b19}.ttx-say.ok{border-left:4px solid #3fcf7a}.ttx-say.bad{border-left:4px solid #e3262d}
.ttx-say ul{margin:6px 0 0;padding-left:18px}
.ttx-recent{margin-top:16px;color:#c5bfb2;font-size:13px}.ttx-recent li{margin:2px 0}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Array<Node | string | null>): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  for (const k of kids) if (k != null) n.append(k);
  return n;
}
const when = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleString('en-US', {timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', minute: '2-digit'}); };

let openNow: HTMLElement | null = null;
/** Opens the sheet. `to` (account ids) or `toUsername` preselects people; `text` fills the message. */
export function openTechText(opts: TechTextOpen = {}, deps: {read?: typeof readTextPeople; send?: typeof sendTechText} = {}): void {
  if (typeof document === 'undefined') return;
  openNow?.remove();
  const read = deps.read ?? readTextPeople, send = deps.send ?? sendTechText;
  if (!document.getElementById('ttx-css')) document.head.append(el('style', {id: 'ttx-css'}, CSS));
  const chosen = new Set(opts.to ?? []);
  const box = el('div', {class: 'ttx', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ttxTitle'});
  const back = el('div', {class: 'ttx-back'}, box);
  const close = () => { back.remove(); document.removeEventListener('keydown', esc); if (openNow === back) openNow = null; };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  back.addEventListener('click', e => { if (e.target === back) close(); });
  document.addEventListener('keydown', esc);
  openNow = back;
  document.body.append(back);

  const head = [el('button', {class: 'ttx-close', type: 'button', 'aria-label': 'Close'}, '×'), el('h2', {id: 'ttxTitle'}, opts.title || 'Text a tech'),
    el('p', {}, 'Goes to their phone as a text from the office line, with your name at the end.')];
  head[0].addEventListener('click', close);
  box.append(...head, el('p', {role: 'status'}, 'Reading who can be texted…'));

  read().then(p => {
    box.replaceChildren(...head);
    if (!p.ok) { box.append(el('div', {class: 'ttx-say bad', role: 'alert'}, p.message)); return; }
    const area = el('textarea', {id: 'ttxText', 'aria-label': 'Message', placeholder: 'What do they need to do?'});
    area.value = opts.text ?? '';
    const count = el('div', {id: 'ttxCount', class: 'ttx-count', role: 'status', 'aria-live': 'polite'});
    area.setAttribute('aria-describedby', 'ttxCount');
    const sendBtn = el('button', {class: 'ttx-send', type: 'button'}, 'Send text');
    const say = el('div', {});
    const people = el('div', {class: 'ttx-people', role: 'group', 'aria-label': 'Who gets it'});
    let sending = false;
    const draw = () => {
      const budget = inspectTechText(area.value, senderFirstName(p.me));
      count.textContent = budget.chars + ' of ' + TECH_TEXT_MAX + ' characters including COS prefix and sender name · ' +
        budget.segments + ' of ' + TECH_TEXT_MAX_SEGMENTS + ' estimated SMS segments (billed per segment)' +
        (area.value.trim() && !budget.ok ? '. ' + budget.reason : '');
      count.className = 'ttx-count' + (area.value.trim() && !budget.ok ? ' over' : '');
      sendBtn.disabled = sending || !chosen.size || !budget.ok;
      sendBtn.textContent = sending ? 'Sending…' : chosen.size > 1 ? 'Send to ' + chosen.size + (p.ownerText ? ' people' : ' techs') : 'Send text';
    };
    if (!p.people.length) people.append(el('p', {}, p.ownerText ? 'No eligible staff or Owner has a phone on file. Enroll an Owner under More > Text customers.' : 'No tech has a phone on file. Techs add theirs in Tech Check, More tools, Phone alerts.'));
    for (const person of p.people) {
      if (opts.toUsername && person.name.toLowerCase().startsWith(opts.toUsername.toLowerCase())) chosen.add(person.id);
      const b = el('button', {class: 'ttx-person', type: 'button', 'aria-pressed': String(chosen.has(person.id)), 'data-person': person.id},
        el('b', {}, person.name), el('small', {}, textPersonRole(person.role) + ' · ends ' + person.last4));
      b.addEventListener('click', () => { chosen.has(person.id) ? chosen.delete(person.id) : chosen.add(person.id); b.setAttribute('aria-pressed', String(chosen.has(person.id))); draw(); });
      people.append(b);
    }
    const picks = el('div', {class: 'ttx-picks', role: 'group', 'aria-label': 'Ready-made messages'});
    for (const k of TECH_TEXT_PICKS) {
      const b = el('button', {class: 'ttx-pick', type: 'button'}, k.label);
      b.addEventListener('click', () => { area.value = k.text; draw(); area.focus(); });
      picks.append(b);
    }
    area.addEventListener('input', draw);
    sendBtn.addEventListener('click', async () => {
      if (sending || !chosen.size || !inspectTechText(area.value, senderFirstName(p.me)).ok || sendBtn.disabled) return;
      sending = true; draw();
      const r = await send([...chosen], area.value);
      sending = false;
      say.className = 'ttx-say ' + (r.ok ? 'ok' : 'bad'); say.setAttribute('role', r.ok ? 'status' : 'alert');
      const misses = r.results.filter(x => !x.sent);
      say.replaceChildren(r.message, misses.length ? el('ul', {}, ...misses.map(x => el('li', {}, x.name + ': ' + (x.why || 'not sent')))) : '');
      if (r.ok) { area.value = ''; chosen.clear(); people.querySelectorAll('[aria-pressed]').forEach(n => n.setAttribute('aria-pressed', 'false')); }
      draw();
    });
    const recent = p.recent.length ? el('div', {class: 'ttx-recent'}, el('b', {}, 'Sent lately'),
      el('ul', {}, ...p.recent.slice(0, 6).map(r => el('li', {}, r.to + ' · ' + when(r.at) + ' · by ' + r.by + (r.status === 'sent' ? '' : ' · ' + (r.status === 'unknown' ? 'may not have gone' : 'not sent')))))) : null;
    box.append(el('span', {class: 'ttx-label'}, 'Who gets it'), people, el('span', {class: 'ttx-label'}, 'Message'), picks,
      el('div', {style: 'margin-top:8px'}, area), count, sendBtn, say, recent || '');
    draw();
    (chosen.size ? area : people.querySelector('button') as HTMLElement | null ?? area).focus();
  });
}
