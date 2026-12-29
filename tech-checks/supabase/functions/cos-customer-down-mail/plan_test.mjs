import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plan, optOutHit, checkReplies} from './index.ts';
const now = new Date('2026-12-19T23:30:00Z');
const item = (o={}) => ({productId:'2252403', label:'Sniper 321', category:'Sniper 2', placement:'FIELD', lifecycle:'UNFLAGGED', customerId:'77',
  customer:'Acme Builders *gate 1234*', street:'100 Main St', city:'Houston', zip:'77064', ...o});
const roster = (o={}) => ({fresh:true, items:[item()], contacts:[{customerId:'77', name:'Pat', email:'pat@acme.com, ops@acme.com'}], tickets:[], ticketsKnown:true, ...o});
test('the standard Alerts notice goes to every customer contact, from IT@', async () => {
  const p = await plan({roster:roster(), product:'2252403', config:{}, now});
  assert.equal(p.ok, true);
  assert.deepEqual(p.mail.to, ['ops@acme.com','pat@acme.com']);
  assert.equal(p.mail.from, 'IT@camerasonsite.com');
  assert.equal(p.mail.subject, 'Camera offline | Sniper 321 | 100 Main St, Houston, 77064');
  assert.match(p.mail.body, /Our monitoring team found Sniper 321 offline/);
  assert.match(p.mail.body, /approve a service call/);
  assert.equal(p.customer, 'Acme Builders');
  assert.doesNotMatch(p.mail.body, /1234/);
});
test('refuses shop, flagged, unknown and contactless units; AT&T only gets the named contact', async () => {
  assert.equal((await plan({roster:roster({items:[item({placement:'SHOP'})]}), product:'2252403', config:{}, now})).ok, false);
  assert.equal((await plan({roster:roster({items:[item({lifecycle:'DO_NOT_USE'})]}), product:'2252403', config:{}, now})).ok, false);
  assert.equal((await plan({roster:roster(), product:'999', config:{}, now})).ok, false);
  assert.match((await plan({roster:roster({contacts:[]}), product:'2252403', config:{}, now})).error, /No customer email/);
  assert.equal((await plan({roster:roster({fresh:false}), product:'2252403', config:{}, now})).ok, false);
  const att = roster({items:[item({customer:'AT&T Mobility'})]});
  assert.match((await plan({roster:att, product:'2252403', config:{}, now})).error, /AT&T contact/);
  assert.deepEqual((await plan({roster:att, product:'2252403', config:{att_contact:'one@att.com'}, now})).mail.to, ['one@att.com']);
});
test('an open ticket changes the wording and warns; a send in the last day warns', async () => {
  const p = await plan({roster:roster({tickets:[{equipmentId:'2252403', number:'22800', status:'Open', type:'Service', created:'2026-12-18T10:00:00Z', scheduled:null}]}),
    product:'2252403', config:{}, now, lastSent:'Sat 3:00 PM CT'});
  assert.match(p.mail.body, /open service ticket/);
  assert.match(p.warnings.join(' '), /#22800/);
  assert.match(p.warnings.join(' '), /already sent Sat 3:00 PM CT/);
});
test('opt-out wording in a reply is caught; ordinary replies are not', async () => {
  for (const t of ['Please remove me from these emails', 'I no longer work at Acme', 'take me off the call list', 'He left the company', 'not on this project anymore', 'Unsubscribe'])
    assert.ok(optOutHit(t), t);
  for (const t of ['Power is back on, thanks', 'Approve service call', 'The breaker tripped']) assert.equal(optOutHit(t), null, t);
  const fake = async url => new Response(JSON.stringify(String(url).includes('/messages?') ? {messages:[{id:'a'}]} : {snippet:'Please take me off this list', payload:{headers:[]}}), {status:200});
  const r = await checkReplies(['pat@acme.com'], {}, fake);
  assert.equal(r.ok, true); assert.equal(r.hits.length, 1);
  const denied = async () => new Response('{}', {status:403});
  assert.equal((await checkReplies(['pat@acme.com'], {}, denied)).error, 'read_not_allowed');
});
test('sent as the Owner: his signature once, IT@ copied', async () => {
  const {asOwner} = await import('./index.ts');
  const p = await plan({roster:roster(), product:'2252403', config:{}, now});
  const m = asOwner(p.mail);
  assert.equal(m.from, 'jmartin@camerasonsite.com');
  assert.deepEqual(m.cc, ['IT@camerasonsite.com']);
  assert.doesNotMatch(m.body, /Cameras Onsite IT/);
  assert.equal(m.body.split('James Martin').length - 1, 1);
  assert.match(m.body, /Our monitoring team found Sniper 321 offline/);
});

test('Claude catches an opt-out the word list misses, and can only add a block', async () => {
  const body = Buffer.from('Please quit sending me these.\n\nOn Mon, IT wrote:\n> unsubscribe').toString('base64url');
  const gmail = async url => new Response(JSON.stringify(String(url).includes('/messages?') ? {messages:[{id:'a'}]}
    : {snippet:'Please quit sending me these.', payload:{headers:[], mimeType:'text/plain', body:{data:body}}}), {status:200});
  const {judgeReplies} = await import('./replyJudge.ts');
  let sent = '';
  const claude = async (_url, o) => { sent = o.body; return new Response(JSON.stringify({stop_reason:'end_turn', content:[{type:'text', text:'{"flag":[{"n":1,"why":"asks to stop"}]}'}]})); };
  const r = await checkReplies(['pat@acme.com'], {}, gmail, x => judgeReplies(x, 'k', claude));
  assert.deepEqual(r.hits, ['pat@acme.com: asks to stop']);
  assert.doesNotMatch(sent, /unsubscribe/);
  const down = await checkReplies(['pat@acme.com'], {}, gmail, x => judgeReplies(x, 'k', async () => new Response('{}', {status:500})));
  assert.deepEqual([down.ok, down.hits.length, down.judged], [true, 0, false]);
});
