// Text customers (More > Text customers). James Martin, 23 Dec 2026, upgrade 6 of eight: "Pick sites, pick a standard
// message (holiday, unit down, tech on the way), and send through Dialpad. People who asked off the list are skipped."
// Three steps on one screen: the message, the sites and their people (read as each site is picked, from Watchful and
// from the Stages call list COS keeps), then the send, which takes two taps. One text per person, never a group text.
// People off the list cannot be ticked. COS keeps no words of what it sends. Replies (24 Dec): what customers texted
// back, the ones waiting for the Owner first; turning reply reading on or off takes two taps. Phone: one column. Desk: two columns.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import './ownerReportDesk.css';
import './textBlastDesk.css';
import StaffTextReminders from './StaffTextReminders';
import {cosTime} from './cosTime';
import {readTextPeople, readTextSetup, sendTestText, sendTexts, setTextOptout, textReplies, readProviderDiagnostic} from './textBlastDesk';
import {MAX_SITES, TEXT_MAX, finalText, findSites, repliesStatus, replyLines, resultLine, sendPlan, stateWords, textProblem, textable, type Picked, type TextPerson, type TextReplies, type TextResult, type TextSetup} from './textBlast';

export type TextReads = {setup: typeof readTextSetup; people: typeof readTextPeople; send: typeof sendTexts; optout: typeof setTextOptout; test: typeof sendTestText; replies?: typeof textReplies; diagnostic?: typeof readProviderDiagnostic};
const REAL: TextReads = {setup: readTextSetup, people: readTextPeople, send: sendTexts, optout: setTextOptout, test: sendTestText, replies: textReplies, diagnostic: readProviderDiagnostic};
const newId = () => crypto.randomUUID();

export default function TextBlastDesk({owner, reads = REAL}: {owner: boolean; reads?: TextReads}) {
  const [setup, setSetup] = useState<TextSetup | null>(null);
  const [problem, setProblem] = useState('');
  const [template, setTemplate] = useState('');
  const [text, setText] = useState('');
  const [find, setFind] = useState('');
  const [order, setOrder] = useState<string[]>([]);
  const [people, setPeople] = useState<Record<string, TextPerson[]>>({});
  const [unread, setUnread] = useState<string[]>([]);
  const [ticks, setTicks] = useState<Picked>({});
  const [from, setFrom] = useState('');
  const [armed, setArmed] = useState(false);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<TextResult[] | null>(null);
  const [say, setSay] = useState<{tone: 'ok' | 'bad'; text: string} | null>(null);
  const [offNumber, setOffNumber] = useState('');
  const [offSay, setOffSay] = useState('');
  const [testing, setTesting] = useState(false);
  const [testSay, setTestSay] = useState<{tone: 'ok' | 'bad'; text: string} | null>(null);
  const [replyArm, setReplyArm] = useState(false);
  const [replyBusy, setReplyBusy] = useState(false);
  const [replySay, setReplySay] = useState('');
  const [diagnosticBusy,setDiagnosticBusy]=useState(false);
  const [diagnosticResult,setDiagnosticResult]=useState<string[]|null>(null);
  const [diagnosticProblem,setDiagnosticProblem]=useState('');
  const request = useRef(newId());   // one id per message and list: a retry after a lost answer cannot text anyone twice

  const load = useCallback(async () => {
    const r = await reads.setup();
    if (!r.ok) { setProblem(r.error); return; }
    setProblem(''); setSetup(r.data);
    setFrom(old => old || (r.data.dialpad.numbers.length === 1 ? r.data.dialpad.numbers[0].number : ''));
  }, [reads]);
  useEffect(() => { if (owner) void load(); }, [owner, load]);

  const changed = () => { setArmed(false); setResults(null); setSay(null); request.current = newId(); };
  const choose = (key: string) => { setTemplate(key); setText(setup?.templates.find(t => t.key === key)?.text ?? ''); changed(); };
  const siteName = (id: string) => setup?.sites?.find(s => s.id === id)?.name ?? '';

  const addSite = async (id: string) => {
    if (order.includes(id) || order.length >= MAX_SITES) return;
    setOrder(o => [...o, id]); setFind(''); changed();
    const r = await reads.people([id]);
    const here = r.ok ? r.data[id] : undefined;
    if (!here) { setUnread(u => [...u, id]); return; }
    setPeople(p => ({...p, [id]: here}));
    setTicks(t => ({...t, [id]: here.filter(textable).map(p => p.hash)}));   // everyone who can be texted starts ticked
  };
  const dropSite = (id: string) => { setOrder(o => o.filter(x => x !== id)); setUnread(u => u.filter(x => x !== id)); changed(); };
  const tick = (site: string, hash: string, on: boolean) => { setTicks(t => ({...t, [site]: on ? [...new Set([...(t[site] ?? []), hash])] : (t[site] ?? []).filter(h => h !== hash)})); changed(); };

  const plan = useMemo(() => sendPlan(order, ticks, people), [order, ticks, people]);
  const wrong = textProblem(text);
  const max = setup?.maxTexts ?? 40;
  const block = !setup ? 'Reading\u2026' : !setup.dialpad.ready ? (setup.dialpad.error || 'Dialpad is not ready.') : setup.quiet ? 'Texts go out 8 AM to 9 PM Central only.'
    : !template ? 'Pick a message.' : wrong ? wrong : !plan.texts ? 'Pick a site and at least one person.' : plan.texts > max ? `That is ${plan.texts} texts. Send ${max} or fewer at a time.` : !from ? 'Pick the number to send from.' : '';
  const preview = text ? finalText(text, siteName(plan.picks[0]?.site ?? order[0] ?? '') || 'your site') : '';

  const send = async () => {
    if (block || sending) return;
    if (!armed) { setArmed(true); return; }
    setSending(true); setSay(null);
    const r = await reads.send({request: request.current, from, template, text, picks: plan.picks});
    setSending(false); setArmed(false);
    if (!r.ok) { setSay({tone: 'bad', text: r.error}); return; }
    setResults(r.data.results); setSay({tone: r.data.results.some(x => x.state === 'sent') ? 'ok' : 'bad', text: resultLine(r.data.results)});
    setSetup(s => s ? {...s, recent: r.data.recent} : s);
  };

  // A test goes to the Owner's own phone only, so it needs no site, no second tap and no quiet hours.
  const testBlock = !setup?.dialpad.ready ? 'Dialpad is not ready.' : !text.trim() ? 'Pick a message first.' : wrong ? wrong : !from ? 'Pick the number to send from.' : '';
  const test = async () => {
    if (testBlock || testing) return;
    setTesting(true); setTestSay(null);
    const r = await reads.test({from, text});
    setTesting(false);
    setTestSay(!r.ok ? {tone: 'bad', text: r.error} : r.data.sent ? {tone: 'ok', text: `Test sent to your phone (ends ${r.data.last4}). It should arrive in under a minute.`} : {tone: 'bad', text: `Test not sent: ${r.data.error || 'Dialpad refused it.'}`});
  };

  const setOff = async (o: {on: boolean; hash?: string; last4?: string; phone?: string; label?: string}) => {
    setOffSay('');
    const r = await reads.optout({...o, reason: o.on ? 'Asked to be taken off' : ''});
    if (!r.ok) { setOffSay(r.error); return false; }
    setSetup(s => s ? {...s, optouts: r.data} : s);
    const off = new Set(r.data.map(x => x.hash));
    setPeople(p => Object.fromEntries(Object.entries(p).map(([site, rows]) => [site, rows.map(x => ({...x, off: !!x.hash && off.has(x.hash)}))])));
    setTicks(t => Object.fromEntries(Object.entries(t).map(([site, hs]) => [site, hs.filter(h => !off.has(h))])));
    changed();
    return true;
  };
  // Replies: turning reply reading on or off takes two taps; Done only says the Owner has read one.
  const replyAct = async (action: 'replies_on' | 'replies_off' | 'reply_done', id?: number) => {
    if (!reads.replies || replyBusy) return;
    if (action !== 'reply_done' && !replyArm) { setReplyArm(true); return; }
    setReplyBusy(true); setReplySay('');
    const r = await reads.replies(action, id);
    setReplyBusy(false); setReplyArm(false);
    if (!r.ok) { setReplySay(r.error); return; }
    setSetup(s => s ? {...s, replies: r.data} : s);
    if (action === 'replies_on') setReplySay('Reply reading is on. Send yourself a practice text and answer it to prove it.');
    if (action === 'replies_off') setReplySay('Reply reading is off.');
  };
  const diagnose=async()=>{
    if(!owner||!reads.diagnostic||diagnosticBusy)return;
    setDiagnosticBusy(true);setDiagnosticResult(null);setDiagnosticProblem('');
    try{
      const r=await reads.diagnostic();
      if(r.ok)setDiagnosticResult(r.data);
      else setDiagnosticProblem('Read failed. No texting settings were changed.');
    }catch{setDiagnosticProblem('Read failed. No texting settings were changed.');}
    finally{setDiagnosticBusy(false);}
  };
  const addOff = async () => { if (await setOff({on: true, phone: offNumber, label: 'Typed in'})) { setOffNumber(''); setOffSay('Off the list.'); } };

  if (!owner) return <section className='ord' aria-label='Text customers'><p className='ord-quiet' role='status'>Text customers is for the owner sign-in.</p></section>;
  const found = setup?.sites ? findSites(setup.sites, find, order) : [];
  return <section className='ord tbd' aria-label='Text customers'>
    <header className='ord-hero'>
      <div role='status' aria-live='polite'>
        <span className='ord-week'>Through Dialpad, one text per person</span>
        <h2>{!setup && !problem ? 'Reading Dialpad and Watchful\u2026' : plan.texts ? `${plan.texts} ${plan.texts === 1 ? 'person' : 'people'} at ${plan.sites} ${plan.sites === 1 ? 'site' : 'sites'}` : 'Text customers'}</h2>
        {setup && <p>{setup.dialpad.ready ? `Dialpad is connected. ${setup.recent.today} of ${setup.recent.cap} texts used today.` : setup.dialpad.error}</p>}
        {setup?.quiet && <p className='ord-problem'>Texts go out 8 AM to 9 PM Central only.</p>}
        {setup?.replies && setup.replies.open.length > 0 && <p className='ord-problem tbd-waiting'>{setup.replies.open.length} {setup.replies.open.length === 1 ? 'reply needs' : 'replies need'} you. They are under Replies below.</p>}
        {setup?.sitesError && <p className='ord-problem'>Watchful sites could not be read: {setup.sitesError}</p>}
        {problem && <p className='ord-problem' role='alert'>{problem}</p>}
      </div>
      <button type='button' className='secondary ord-refresh' onClick={() => void load()}>Read again</button>
    </header>

    <StaffTextReminders/>
    {reads.diagnostic && <section className='ord-card' aria-label='Dialpad provider diagnostic'>
      <h3>Dialpad reply diagnostic</h3>
      <p className='ord-note'>Read-only: checks callback and SMS subscription lists. Does not send texts, enable replies, or change any settings.</p>
      <button type='button' className='secondary' disabled={diagnosticBusy} onClick={()=>void diagnose()}>{diagnosticBusy?'Reading provider lists…':'Check Dialpad reply connection'}</button>
      {diagnosticProblem&&<p className='ord-problem' role='alert'>{diagnosticProblem}</p>}
      {diagnosticResult&&<details open><summary>Read-only result (not proof of messaging)</summary><ul className='ord-lines'>{diagnosticResult.map((line,i)=><li key={i}>{line}</li>)}</ul></details>}
    </section>}
    {setup && <ul className='ord-list'>
      <li className='ord-card' data-section='message'>
        <h3>1. The message</h3>
        <div className='tbd-chips' role='group' aria-label='Standard messages'>{setup.templates.map(t => <button key={t.key} type='button' className='tbd-chip' aria-pressed={template === t.key} onClick={() => choose(t.key)}>{t.label}</button>)}</div>
        <label className='tbd-field'>Message
          <textarea rows={4} value={text} maxLength={600} aria-label='Message' placeholder='Pick a standard message, or write your own.' onChange={e => { setText(e.target.value); if (!template) setTemplate('custom'); changed(); }}/></label>
        <p className='ord-note'>{'{site}'} becomes each site{'\u2019'}s name. {preview ? `${preview.length} of ${TEXT_MAX} characters.` : ''}</p>
        {preview && <p className='tbd-preview' aria-label='What they will read'>{preview}</p>}
        {text && wrong && <p className='ord-problem'>{wrong}</p>}
      </li>

      <li className='ord-card' data-section='sites'>
        <h3>2. The sites and people</h3>
        <label className='tbd-field'>Find a site
          <input type='search' value={find} aria-label='Find a site' placeholder='Type a site name' disabled={!setup.sites || order.length >= MAX_SITES} onChange={e => setFind(e.target.value)}/></label>
        {found.length > 0 && <ul className='tbd-found' aria-label='Matching sites'>{found.map(s => <li key={s.id}><button type='button' className='secondary' onClick={() => void addSite(s.id)}>{s.name}</button></li>)}</ul>}
        {find && setup.sites && !found.length && <p className='ord-note'>No site matches.</p>}
        {order.map(id => { const rows = people[id]; return <div key={id} className='tbd-site' data-site={id}>
          <div className='tbd-sitehead'><b>{siteName(id)}</b><button type='button' className='secondary' onClick={() => dropSite(id)} aria-label={`Remove ${siteName(id)}`}>Remove</button></div>
          {unread.includes(id) ? <p className='ord-problem'>The people at this site could not be read.</p> : !rows ? <p className='ord-note'>Reading who is at this site{'\u2026'}</p>
            : !rows.length ? <p className='ord-note'>Nobody is on file for this site, in Watchful or in Stages.</p>
            : <ul className='tbd-people'>{rows.map((p, i) => <li key={p.hash || i} data-off={p.off || undefined}>
              <label><input type='checkbox' disabled={!textable(p)} checked={textable(p) && (ticks[id] ?? []).includes(p.hash)} onChange={e => tick(id, p.hash, e.target.checked)}/>
                <span><b>{p.name || 'No name'}</b><small>{p.off ? 'Off the list' : p.hash ? p.phone : 'No number a text can reach'}{p.source ? <i className='tbd-src' data-src={p.source}>{p.source}</i> : null}</small></span></label>
              {p.hash && <button type='button' className='secondary tbd-off' onClick={() => void setOff({on: !p.off, hash: p.hash, last4: p.last4, label: `${p.name || 'No name'} \u00b7 ${siteName(id)}`})}>{p.off ? 'Put back' : 'Take off the list'}</button>}
            </li>)}</ul>}
        </div>; })}
        {!order.length && <p className='ord-note'>The people come from each site{'\u2019'}s Watchful contacts{setup.stages ? ` and its Stages call list (${setup.stages.people} people at ${setup.stages.sites} sites, cell numbers only, loaded ${cosTime(setup.stages.at, 'earlier')})` : ''}. Up to {MAX_SITES} sites a send.</p>}
      </li>

      <li className='ord-card tbd-send' data-section='send'>
        <h3>3. Send</h3>
        <label className='tbd-field'>Send from
          <select value={from} aria-label='Send from' disabled={!setup.dialpad.ready} onChange={e => { setFrom(e.target.value); changed(); }}>
            <option value=''>{setup.dialpad.ready ? 'Pick the Dialpad number' : 'Dialpad is not ready'}</option>{setup.dialpad.numbers.map(n => <option key={n.number} value={n.number}>{n.label}</option>)}</select></label>
        <div className='tbd-acts'><button type='button' className='tbd-go' data-armed={armed || undefined} disabled={!!block || sending || !!results} onClick={() => void send()}>
          {sending ? 'Sending\u2026' : armed ? `Tap again to text ${plan.texts} ${plan.texts === 1 ? 'person' : 'people'}` : `Send ${plan.texts || ''} ${plan.texts === 1 ? 'text' : 'texts'}`.replace('  ', ' ')}</button></div>
        <p role='status' aria-live='polite' className='tbd-say' data-tone={say?.tone}>{say ? say.text + (results ? ' Change the message or the people to send again.' : '') : block || 'Each person gets their own text. Nobody sees anyone else.'}</p>
        {setup.testLast4 && <div className='tbd-test'>
          <button type='button' className='secondary' disabled={!!testBlock || testing} onClick={() => void test()}>{testing ? 'Sending the test\u2026' : `Send a test to my phone (ends ${setup.testLast4})`}</button>
          <p role='status' aria-live='polite' className='ord-note tbd-test-say' data-tone={testSay?.tone}>{testSay ? testSay.text : testBlock || 'Only your phone gets it. No customer is texted.'}</p></div>}
        {results && <ul className='ord-lines tbd-results'>{results.map((r, i) => <li key={i} className={r.state === 'sent' ? '' : 'ord-bad'}><b>{r.name || 'No name'}{r.last4 ? ` \u00b7 ends ${r.last4}` : ''}</b><span>{r.siteName}{r.siteName ? ' \u00b7 ' : ''}{stateWords(r.state)}{r.error ? `: ${r.error}` : ''}</span></li>)}</ul>}
      </li>

      {setup.replies && <RepliesCard replies={setup.replies} armed={replyArm} busy={replyBusy} say={replySay} act={(a, id) => void replyAct(a, id)}/>}

      <li className='ord-card' data-section='off'>
        <h3>Off the list <span className='tbd-n'>{setup.optouts.length}</span></h3>
        <p className='ord-note'>{setup.replies?.on ? 'These people are never texted from COS. A person who replies STOP is added here by COS; add anyone who asks another way.' : 'These people are never texted from COS. COS cannot read replies, so add anyone who asks to stop.'}</p>
        <div className='tbd-add'><input type='tel' value={offNumber} aria-label='Number to take off the list' placeholder='Phone number' onChange={e => setOffNumber(e.target.value)}/>
          <button type='button' className='secondary' disabled={offNumber.replace(/\D/g, '').length < 10} onClick={() => void addOff()}>Take off the list</button></div>
        {offSay && <p className='ord-note' role='status'>{offSay}</p>}
        <ul className='ord-lines'>{setup.optouts.map(o => <li key={o.hash}><b>{o.label || 'Number'} {'\u00b7'} ends {o.last4}</b><span>{cosTime(o.at, '')}{o.by ? ` \u00b7 ${o.by}` : ''}
          <button type='button' className='secondary tbd-off' onClick={() => void setOff({on: false, hash: o.hash, last4: o.last4})}>Put back</button></span></li>)}</ul>
      </li>

      <li className='ord-card' data-section='recent'>
        <h3>Recent sends</h3>
        {setup.recent.sends.length ? <ul className='ord-lines'>{setup.recent.sends.map(s => <li key={s.id} className={s.failed || s.unknown ? 'ord-bad' : ''}>
          <b>{setup.templates.find(t => t.key === s.template)?.label ?? s.template} {'\u00b7'} {s.sent} sent{s.failed ? `, ${s.failed} not sent` : ''}{s.unknown ? `, ${s.unknown} not known` : ''}</b>
          <span>{cosTime(s.at, '')} {'\u00b7'} {s.sites} {s.sites === 1 ? 'site' : 'sites'}{s.by ? ` \u00b7 ${s.by}` : ''}</span></li>)}</ul> : <p className='ord-note'>Nothing has been sent from COS yet.</p>}
      </li>
    </ul>}
    {setup?.replies?.on && <p className='ord-quiet tbd-keeps'>While reply reading is on, COS keeps the words of each reply for 30 days, with the number{'\u2019'}s last four digits, so you can read the ones it could not handle.</p>}
    <p className='ord-quiet'>{setup?.stages ? 'COS keeps the Stages call list (names and cell numbers) so it can text those people. It keeps no message text, and a send is logged only as who sent which standard message, to a number\u2019s last four digits, and when.'
      : 'COS keeps no phone number and no message text: only who sent which standard message, to a number\u2019s last four digits, and when.'}</p>
  </section>;
}

/** What customers texted back. The ones COS could not handle are first, each with what they wrote and why it waits. */
function RepliesCard({replies, armed, busy, say, act}: {replies: TextReplies; armed: boolean; busy: boolean; say: string; act: (a: 'replies_on' | 'replies_off' | 'reply_done', id?: number) => void}) {
  const status = repliesStatus(replies), turn = replies.on ? 'replies_off' : 'replies_on';
  return <li className='ord-card tbd-replies' data-section='replies' data-on={replies.on || undefined}>
    <h3>Replies {replies.open.length > 0 && <span className='tbd-n tbd-n-hot'>{replies.open.length}</span>}</h3>
    <p className='tbd-rstatus' data-tone={status.tone} role='status'>{status.text}</p>
    {replies.on && <p className='ord-note'>{replies.lastAt ? `Last reply ${cosTime(replies.lastAt, 'earlier')}.` : 'No reply has arrived yet.'}{replies.onAt ? ` On since ${cosTime(replies.onAt, 'earlier')}${replies.onBy ? `, by ${replies.onBy}` : ''}.` : ''}</p>}
    {replies.open.length > 0 && <ul className='tbd-rlist' aria-label='Replies that need you'>{replies.open.map(r => { const l = replyLines(r); return <li key={r.id} data-kind={r.kind}>
      <div className='tbd-rhead'><b>{l.who}</b><small>{cosTime(r.at, '')}</small></div>
      {l.words ? <q className='tbd-rwords'>{l.words}</q> : <span className='tbd-rwords tbd-rnone'>No words arrived.</span>}
      <p className='tbd-rdid'>{l.did}</p>
      {l.where && <p className='ord-note'>{l.where}</p>}
      <button type='button' className='secondary' disabled={busy} onClick={() => act('reply_done', r.id)} aria-label={`Done with the reply from ${l.who}`}>Done</button>
    </li>; })}</ul>}
    {replies.on && !replies.open.length && <p className='ord-note'>No reply is waiting for you.</p>}
    {replies.done.length > 0 && <details className='tbd-rdone'><summary>Handled, last 30 days ({replies.done.length})</summary>
      <ul className='ord-lines'>{replies.done.map(r => { const l = replyLines(r); return <li key={r.id}><b>{l.who}{l.words ? `: \u201c${l.words}\u201d` : ''}</b>
        <span>{l.did}{l.where ? ` ${l.where}.` : ''} {cosTime(r.at, '')}{r.handledBy ? ` \u00b7 read by ${r.handledBy}` : ''}</span></li>; })}</ul></details>}
    <div className='tbd-acts'><button type='button' className='secondary tbd-rturn' data-armed={armed || undefined} disabled={busy} onClick={() => act(turn)}>
      {busy ? 'Working\u2026' : armed ? (replies.on ? 'Tap again to turn it off' : 'Tap again to turn it on') : replies.on ? 'Turn reply reading off' : 'Turn reply reading on'}</button></div>
    {say && <p className='ord-note' role='status'>{say}</p>}
  </li>;
}
