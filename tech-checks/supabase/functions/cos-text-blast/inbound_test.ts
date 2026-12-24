// The /inbound path of cos-text-blast, run as the real handler with every outside call replaced: no database, no
// Dialpad, no holiday calendar. Run: npx -y deno test --allow-env --allow-net tech-checks/supabase/functions/cos-text-blast/inbound_test.ts
// (no request leaves the machine: fetch is replaced before the function loads).
const SECRET = 'a'.repeat(64), OFFICE = '+12815177600', TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';
Deno.env.set('SUPABASE_URL', 'https://cos.test'); Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-test'); Deno.env.set('SUPABASE_ANON_KEY', 'anon-test'); Deno.env.set('DIALPAD_API_KEY', 'dialpad-test');
Deno.env.delete('COS_TEXT_FROM');

type Call = { to: string; body: any };
const world = { role: 'owner', raw: [] as string[], set: [] as any[], hookStatus: 200, enabled: true, asks: [] as unknown[], seen: new Set<string>(), calls: [] as Call[], nextId: 1, calendar: { ok: true, saved: '24-hour monitoring from Fri May 28, 6:00 PM.' } as unknown, calendarStatus: 200, off: [] as { hash: string }[] };
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  let body: any = null; try { body = typeof init?.body === 'string' ? JSON.parse(init.body) : null; } catch { /* a body written by hand to keep long ids exact */ }
  const name = url.startsWith('https://cos.test/rest/v1/rpc/') ? url.split('/rpc/')[1] : url.startsWith('https://cos.test/functions/v1/') ? url.split('/v1/')[1] : url.startsWith('https://dialpad.com/api/v2/') ? 'dialpad:' + url.split('/v2/')[1] : 'other:' + url;
  world.calls.push({ to: name, body });
  // Turning reply reading on: the Owner's sign-in, then Dialpad. Ids are longer than a JavaScript number holds.
  if (url.startsWith('https://cos.test/auth/v1/user')) return Promise.resolve(json({ id: '11111111-1111-4111-8111-111111111111' }));
  if (url.startsWith('https://cos.test/rest/v1/profiles')) return Promise.resolve(json([{ user_id: '11111111-1111-4111-8111-111111111111', full_name: 'Synthetic Owner', role: world.role, active: true, archived_at: null }]));
  if (name.startsWith('dialpad:numbers')) return Promise.resolve(new Response('{"items":[{"number":"+18325550101","target_id":5000000000000001,"target_type":"user"},{"number":"+12815177600","target_id":61234567890123456789,"target_type":"office"}]}'));
  if (name === 'dialpad:webhooks') { world.raw.push(String(init?.body)); return Promise.resolve(new Response('{"hook_url":"x","id":"71234567890123456789","signature":{"algo":"HS256","type":"jwt"}}', { status: world.hookStatus })); }
  if (name === 'dialpad:subscriptions/sms') { world.raw.push(String(init?.body)); return Promise.resolve(new Response('{"direction":"inbound","enabled":true,"id":"81234567890123456789","webhook":{"id":"71234567890123456789"}}')); }
  if (name.startsWith('dialpad:webhooks/') || name.startsWith('dialpad:subscriptions/sms/')) return Promise.resolve(json({}));
  if (name === 'cos_text_reply_settings_set_v1') { world.set.push(body); return Promise.resolve(json({ ok: true })); }
  if (name === 'cos_text_replies_v1') return Promise.resolve(json({ settings: { enabled: true }, open: [], done: [] }));
  if (name === 'cos_text_reply_secret_v1') return Promise.resolve(json(SECRET));
  if (name === 'cos_text_reply_settings_v1') return Promise.resolve(json({ enabled: world.enabled, proven_at: '2027-05-01T00:00:00Z' }));
  if (name === 'cos_text_reply_claim_v1') { if (world.seen.has(body.p_event)) return Promise.resolve(json(null)); world.seen.add(body.p_event); return Promise.resolve(json(world.nextId++)); }
  if (name === 'cos_text_reply_open_v1') return Promise.resolve(json(world.asks));
  if (name === 'cos_text_optout_set_v1') return Promise.resolve(json({ ok: true }));
  if (name === 'cos_text_optouts_v1') return Promise.resolve(json(world.off));
  if (name === 'cos_text_reply_finish_v1' || name === 'cos_text_reply_confirm_v1') return Promise.resolve(json(true));
  if (name === 'holiday-cal') return Promise.resolve(json(world.calendar, world.calendarStatus));
  if (name === 'dialpad:sms') return Promise.resolve(json({ id: 1 }));
  return Promise.resolve(json({ error: 'unexpected call ' + name }, 500));
}) as typeof fetch;

let handler: (r: Request) => Response | Promise<Response> = () => new Response('unset', { status: 500 });
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof handler) => { handler = h; return { finished: Promise.resolve(), shutdown: () => Promise.resolve() }; };
await import('./index.ts');

const b64 = (v: Uint8Array | string) => btoa(typeof v === 'string' ? v : String.fromCharCode(...v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function signed(payload: unknown, secret = SECRET): Promise<string> {
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) + '.' + b64(JSON.stringify(payload));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return head + '.' + b64(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(head))));
}
let eventId = 100;
const text = (words: string | null, over: Record<string, unknown> = {}) => ({ id: ++eventId, direction: 'inbound', from_number: '+18325550142', to_number: [OFFICE], ...(words == null ? {} : { text: words }), ...over });
async function post(body: string, method = 'POST') {
  world.calls.length = 0;
  const r = await handler(new Request('https://cos.test/functions/v1/cos-text-blast/inbound', { method, body: method === 'POST' ? body : undefined }));
  return { status: r.status, json: await r.json(), calls: world.calls.map((c) => c.to), sent: world.calls.filter((c) => c.to === 'dialpad:sms').map((c) => c.body), saved: world.calls.filter((c) => c.to === 'holiday-cal').map((c) => c.body),
    finished: world.calls.filter((c) => c.to === 'cos_text_reply_finish_v1').map((c) => [c.body.p_kind, c.body.p_choice, c.body.p_site]) };
}
const eq = (a: unknown, b: unknown, what = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}\n  got      ${JSON.stringify(a)}\n  expected ${JSON.stringify(b)}`); };
const ASK = { label: 'memorial_day_2027', holiday: 'Memorial Day', site: 'ACE Spring', person: 'Pat Lee', sites: 1, practice: false, answer_by: '2999-05-26', token: TOKEN };

Deno.test('a text nobody signed, or signed with another secret, does nothing', async () => {
  world.asks = [ASK];
  for (const body of [JSON.stringify(text('1')), await signed(text('1'), 'b'.repeat(64)), 'x.y.z', '']) {
    const r = await post(body);
    eq(r.status >= 400, true, 'refused');
    eq(r.calls.filter((c) => c !== 'cos_text_reply_secret_v1'), [], 'nothing past reading the secret');
  }
  eq((await post('', 'GET')).status, 405);
});

Deno.test('a reply of 1 from a person asked about one site is saved through the answer page, then confirmed by one text', async () => {
  world.asks = [ASK]; world.enabled = true; world.calendar = { ok: true, saved: '24-hour monitoring from Fri May 28, 6:00 PM.' }; world.calendarStatus = 200;
  const r = await post(await signed(text(' 1 ')));
  eq(r.status, 200);
  eq(r.saved, [{ action: 'answer_save', t: TOKEN, choice: 'closed', name: 'Text reply (number ending 0142)', note: 'Answered by text' }], 'the site\'s own link token, the choice, and who');
  eq(r.finished, [['answer', 'closed', 'ACE Spring']]);
  eq(r.sent.length, 1, 'one text back');
  eq([r.sent[0].from_number, r.sent[0].to_numbers], [OFFICE, ['+18325550142']], 'from the office line, to the person who replied and nobody else');
  if (!/^Cameras Onsite: got it\. ACE Spring is set to CLOSED for Memorial Day: 24-hour monitoring from Fri May 28, 6:00 PM\./.test(r.sent[0].text)) throw new Error('confirmation words: ' + r.sent[0].text);
  eq(r.calls.includes('cos_text_reply_confirm_v1'), true);
  // "2" is no change.
  const two = await post(await signed(text('No change')));
  eq(two.saved.map((s) => s.choice), ['normal']);
});

Deno.test('the same event twice is handled once', async () => {
  world.asks = [ASK];
  const body = await signed(text('1'));
  eq((await post(body)).saved.length, 1);
  const again = await post(body);
  eq([again.status, again.saved, again.sent, again.finished], [200, [], [], []]);
});

Deno.test('STOP takes the number off the list and gets no text back; anything unclear, late or for several sites changes nothing', async () => {
  world.asks = [ASK];
  const stop = await post(await signed(text('STOP')));
  eq([stop.saved, stop.sent, stop.finished.map((f) => f[0])], [[], [], ['stop']]);
  eq(stop.calls.includes('cos_text_optout_set_v1'), true);
  const odd = await post(await signed(text('we close at noon friday')));
  eq([odd.saved, odd.sent, odd.finished.map((f) => f[0])], [[], [], ['unclear']]);
  world.asks = [{ ...ASK, answer_by: '2020-01-01' }];
  const late = await post(await signed(text('1')));
  eq([late.saved, late.sent, late.finished.map((f) => f[0])], [[], [], ['late']]);
  world.asks = [ASK, { ...ASK, site: 'ACE Tomball', token: TOKEN.replace('A', 'B') }];
  const many = await post(await signed(text('1')));
  eq([many.saved, many.sent, many.finished.map((f) => f[0])], [[], [], ['multi']]);
  world.asks = [];
  const none = await post(await signed(text('1')));
  eq([none.saved, none.sent, none.finished.map((f) => f[0])], [[], [], ['unknown']]);
  const bare = await post(await signed(text(null)));
  eq([bare.saved, bare.sent, bare.finished.map((f) => f[0])], [[], [], ['wordless']]);
});

Deno.test('a text to another line, an outgoing text, or any text while reply reading is off is dropped before anything is kept', async () => {
  world.asks = [ASK];
  for (const event of [text('1', { to_number: ['+18325550101'] }), text('1', { direction: 'outbound' }), text('1', { from_number: 'unknown' })]) {
    const r = await post(await signed(event));
    eq([r.status, r.json.ignored, r.calls], [200, true, ['cos_text_reply_secret_v1']], 'nothing is claimed, saved or sent');
  }
  world.enabled = false;
  const off = await post(await signed(text('1')));
  eq([off.json.ignored, off.saved, off.sent, off.calls.includes('cos_text_reply_claim_v1')], [true, [], [], false]);
  world.enabled = true;
});

Deno.test('an answer the calendar refuses is kept for the Owner and nobody is told it was saved', async () => {
  world.asks = [ASK]; world.calendar = { ok: false, error: 'This holiday is over.' }; world.calendarStatus = 400;
  const r = await post(await signed(text('1')));
  eq([r.sent, r.finished.map((f) => f[0])], [[], ['refused']]);
  // A test link's answer (which saves nothing) is never reported as saved either.
  world.calendar = { ok: true, test: true, saved: 'x' }; world.calendarStatus = 200;
  const t = await post(await signed(text('1')));
  eq([t.sent, t.finished.map((f) => f[0])], [[], ['refused']]);
  world.calendar = { ok: true, saved: 'No change: your site keeps its normal schedule.' };
});

Deno.test('a person who is off the list gets no text back, even when their answer is saved', async () => {
  world.asks = [ASK]; world.calendar = { ok: true, saved: '24-hour monitoring.' }; world.calendarStatus = 200;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('cos-text:service-test'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hash = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('+18325550142')))].map((b) => b.toString(16).padStart(2, '0')).join('');
  world.off = [{ hash }];
  const r = await post(await signed(text('1')));
  eq([r.saved.length, r.sent], [1, []]);
  world.off = [];
});

const owner = (action: string) => { world.calls.length = 0; world.raw.length = 0; world.set.length = 0;
  return handler(new Request('https://cos.test/functions/v1/cos-text-blast', { method: 'POST', headers: { Authorization: 'Bearer owner-token', 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })); };

Deno.test('turning reply reading on asks Dialpad for the office line\u2019s incoming texts only, with ids kept exact and a secret no one sees', async () => {
  world.role = 'owner'; world.hookStatus = 200; world.enabled = false;
  const r = await owner('replies_on');
  eq(r.status, 200);
  const hook = JSON.parse(world.raw[0]);
  eq(hook.hook_url, 'https://cos.test/functions/v1/cos-text-blast/inbound');
  eq(/^[0-9a-f]{64}$/.test(hook.secret), true, 'a new random secret');
  eq(world.raw[1], '{"direction":"inbound","enabled":true,"endpoint_id":71234567890123456789,"target_type":"office","target_id":61234567890123456789}', 'the subscription, digit for digit');
  eq([world.set[0].p_enabled, world.set[0].p_webhook, world.set[0].p_subscription, world.set[0].p_secret === hook.secret, world.set[0].p_name], [true, '71234567890123456789', '81234567890123456789', true, 'Synthetic Owner']);
  eq(JSON.stringify(await r.json()).includes(hook.secret), false, 'the secret is not in the answer to the browser');
  // Dialpad refusing: reply reading stays off and the reason is passed on.
  world.hookStatus = 403;
  const no = await owner('replies_on');
  eq([no.status, world.set.length], [409, 0]);
  world.hookStatus = 200;
  // Off: the subscription and the webhook are removed at Dialpad, then the setting is cleared.
  world.enabled = true;
  const off = await owner('replies_off');
  eq(off.status, 200);
  eq([world.set[0].p_enabled, world.set[0].p_secret], [false, null]);
});

Deno.test('only the Owner can turn reply reading on or off, or mark a reply read', async () => {
  world.role = 'it';
  for (const action of ['replies_on', 'replies_off', 'replies']) {
    const r = await owner(action);
    eq(r.status, 403, action);
    eq(world.calls.some((c) => c.to.startsWith('dialpad:') || c.to === 'cos_text_reply_settings_set_v1'), false);
  }
  world.role = 'owner';
});
