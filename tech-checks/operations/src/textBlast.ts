// Text customers (More > Text customers). James Martin, 23 Dec 2026, upgrade 6 of eight: "Pick sites, pick a standard
// message (holiday, unit down, tech on the way), and send through Dialpad. People who asked off the list are skipped."
// Pure: what the server's answers mean, who is picked, what the message will read, and what a send did.
// finalText and textProblem say the same thing as cos-text-blast/rules.ts (a test holds the two together); the server
// decides, this is the preview.
export type TextTemplate = {key: string; label: string; text: string};
export type TextNumber = {number: string; label: string};
export type TextSite = {id: string; name: string};
export type TextPerson = {name: string; phone: string; last4: string; hash: string; off: boolean; source: '' | 'Watchful' | 'Stages'};
export type TextOptout = {hash: string; last4: string; label: string; reason: string; by: string; at: string};
export type TextSend = {id: string; at: string; by: string; template: string; sent: number; failed: number; unknown: number; sites: number};
export type TextSetup = {dialpad: {ready: boolean; numbers: TextNumber[]; error: string}; sites: TextSite[] | null; sitesError: string; templates: TextTemplate[];
  optouts: TextOptout[]; recent: {today: number; cap: number; sends: TextSend[]}; quiet: boolean; maxTexts: number; testLast4: string;
  stages: {people: number; sites: number; at: string} | null;   // the Stages call list COS keeps, or null when there is none
  replies: TextReplies | null};   // what customers texted back, or null where reply reading is not built in yet
/** One text a customer sent back. `look` rows wait for the Owner; the rest COS handled (an answer saved, a STOP honoured). */
export type TextReply = {id: number; at: string; last4: string; person: string; kind: string; words: string; holiday: string; site: string; choice: '' | 'closed' | 'normal'; result: string;
  confirm: '' | 'sent' | 'failed'; handledAt: string; handledBy: string};
export type TextReplies = {on: boolean; onAt: string; onBy: string; lastAt: string; proven: boolean; wordless: boolean; open: TextReply[]; done: TextReply[]};
export type TextResult = {site: string; siteName: string; name: string; last4: string; state: string; error: string};
export const TEXT_MAX = 320, MAX_SITES = 25;

const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : '';
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
const list = (v: unknown): Record<string, unknown>[] => Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)) : [];
const HASH = /^[0-9a-f]{64}$/;

export function parseOptouts(v: unknown): TextOptout[] {
  return list(v).filter(o => HASH.test(str(o.hash))).map(o => ({hash: str(o.hash), last4: str(o.last4, 4), label: str(o.label, 120), reason: str(o.reason), by: str(o.by, 80), at: str(o.at, 40)}));
}
export function parseRecent(v: unknown): TextSetup['recent'] {
  const r = v && typeof v === 'object' ? v as Record<string, unknown> : {};
  return {today: num(r.today), cap: num(r.cap) || 300, sends: list(r.sends).map(s => ({id: str(s.id, 40), at: str(s.at, 40), by: str(s.by, 80), template: str(s.template, 20),
    sent: num(s.sent), failed: num(s.failed), unknown: num(s.unknown), sites: num(s.sites)}))};
}
export function parseSetup(v: unknown): TextSetup | null {
  if (!v || typeof v !== 'object') return null;
  const j = v as Record<string, unknown>, d = j.dialpad && typeof j.dialpad === 'object' ? j.dialpad as Record<string, unknown> : null;
  const templates = list(j.templates).filter(t => str(t.key) && str(t.label)).map(t => ({key: str(t.key, 20), label: str(t.label, 40), text: str(t.text, 600)}));
  if (!d || !templates.length) return null;
  const limits = j.limits && typeof j.limits === 'object' ? j.limits as Record<string, unknown> : {};
  return {dialpad: {ready: d.ready === true, numbers: list(d.numbers).filter(n => /^\+1\d{10}$/.test(str(n.number))).map(n => ({number: str(n.number, 12), label: str(n.label, 80)})), error: str(d.error)},
    sites: Array.isArray(j.sites) ? list(j.sites).filter(s => str(s.id) && str(s.name)).map(s => ({id: str(s.id, 40), name: str(s.name, 160)})) : null, sitesError: str(j.sitesError),
    templates, optouts: parseOptouts(j.optouts), recent: parseRecent(j.recent), quiet: j.quiet === true, maxTexts: num(limits.texts) || 40,
    testLast4: /^\d{4}$/.test(str((j.test as {last4?: unknown} | null)?.last4)) ? str((j.test as {last4?: unknown}).last4) : '', stages: parseStages(j.stages), replies: parseReplies(j.replies)};
}
const reply = (r: Record<string, unknown>): TextReply => ({id: num(r.id), at: str(r.at, 40), last4: /^\d{4}$/.test(str(r.last4)) ? str(r.last4) : '', person: str(r.person, 80), kind: str(r.kind, 12),
  words: str(r.words, 600), holiday: str(r.holiday, 80), site: str(r.site, 160), choice: r.choice === 'closed' || r.choice === 'normal' ? r.choice : '', result: str(r.result, 300),
  confirm: r.confirm === 'sent' || r.confirm === 'failed' ? r.confirm : '', handledAt: str(r.handled_at, 40), handledBy: str(r.handled_by, 80)});
/** The reply list as the server gives it. Null (no reply reading on this server yet) keeps the screen exactly as it was. */
export function parseReplies(v: unknown): TextReplies | null {
  const j = v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
  const s = j?.settings && typeof j.settings === 'object' ? j.settings as Record<string, unknown> : null;
  if (!j || !s || typeof s.enabled !== 'boolean') return null;
  return {on: s.enabled, onAt: str(s.on_at, 40), onBy: str(s.on_by, 80), lastAt: str(s.last_event_at, 40), proven: s.enabled && !!str(s.proven_at, 40), wordless: s.enabled && !!str(s.wordless_at, 40) && !str(s.proven_at, 40),
    open: list(j.open).map(reply).filter(r => r.id > 0), done: list(j.done).map(reply).filter(r => r.id > 0)};
}
const WHO = (r: TextReply) => r.person ? `${r.person}${r.last4 ? ` \u00b7 ends ${r.last4}` : ''}` : r.last4 ? `Number ending ${r.last4}` : 'A number';
const DID: Record<string, string> = {answer: 'Saved', stop: 'Taken off the list', start: 'Asked to be texted again', late: 'Too late', unclear: 'Could not be read', multi: 'More than one site',
  unknown: 'No open holiday question', wordless: 'Arrived without its words', refused: 'Not saved', pending: 'COS did not finish reading it'};
/** A reply as the screen prints it: who, what they wrote, what COS did, and where. */
export function replyLines(r: TextReply): {who: string; words: string; did: string; where: string} {
  const did = r.kind === 'answer' ? `Saved: ${r.choice === 'closed' ? 'Closed, 24-hour monitoring' : 'No change'}${r.confirm === 'sent' ? '. COS texted back what it saved' : r.confirm === 'failed' ? '. The text back did not go' : ''}`
    : DID[r.kind] ?? 'Needs a look';
  return {who: WHO(r), words: r.words, did: r.kind === 'answer' || !r.result ? did + '.' : r.result.startsWith(did) ? r.result : `${did}. ${r.result}`, where: [r.holiday, r.site].filter(Boolean).join(' \u00b7 ')};
}
/** The one line under the Replies heading: what reply reading is doing right now, said plainly. */
export function repliesStatus(r: TextReplies): {tone: 'ok' | 'warn' | 'off'; text: string} {
  if (!r.on) return {tone: 'off', text: 'Reply reading is off. COS does not see what customers text back, so add anyone who asks to stop by hand.'};
  if (r.wordless) return {tone: 'warn', text: 'Dialpad is sending replies without their words. Make the Dialpad key with Message content export ticked, save it on COS, then turn reply reading off and on.'};
  if (!r.proven) return {tone: 'warn', text: 'Reply reading is on, but no reply has arrived yet. Until one does, customers are not told they can answer by text. Run a practice and answer its text with 1.'};
  return {tone: 'ok', text: 'Reply reading is on. A customer asked about one site can reply 1 (closed) or 2 (no change) by the last day to answer: COS saves it and texts back what it saved. STOP takes the person off the list. Anything else waits here for you. COS reads only replies to the office line, from numbers it has texted.'};
}
function parseStages(v: unknown): TextSetup['stages'] {
  const s = v && typeof v === 'object' ? v as Record<string, unknown> : null;
  return s && num(s.people) > 0 ? {people: num(s.people), sites: num(s.sites), at: str(s.at, 40)} : null;
}
export function parsePeople(v: unknown): Record<string, TextPerson[]> {
  const out: Record<string, TextPerson[]> = {}, j = v && typeof v === 'object' ? (v as {contacts?: unknown}).contacts : null;
  if (!j || typeof j !== 'object') return out;
  for (const [site, rows] of Object.entries(j as Record<string, unknown>))
    out[site] = list(rows).map(p => ({name: str(p.name, 60), phone: str(p.phone, 20), last4: str(p.last4, 4), hash: HASH.test(str(p.hash)) ? str(p.hash) : '', off: p.off === true,
      source: p.source === 'Stages' ? 'Stages' as const : p.source === 'Watchful' ? 'Watchful' as const : '' as const}));
  return out;
}
export function parseResults(v: unknown): TextResult[] {
  return list((v as {results?: unknown})?.results).map(r => ({site: str(r.site, 40), siteName: str(r.siteName, 160), name: str(r.name, 60), last4: str(r.last4, 4), state: str(r.state, 20), error: str(r.error)}));
}

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
/** The text one site's people get: the site name filled in, and the opt-out line always on the end. */
export function finalText(text: string, site: string): string {
  const body = clean(text.split('{site}').join(clean(site) || 'your site'));
  return /\bSTOP\b/.test(body) ? body : body + ' Reply STOP to opt out.';
}
/** Why a message cannot go, or '' when it can. */
export function textProblem(text: string): string {
  const t = clean(text);
  if (t.length < 10) return 'Write the message first.';
  if (/\[[^\]]*\]/.test(t)) return 'Replace the words in [BRACKETS] first.';
  if (/\{(?!site\})[^}]*\}/.test(t)) return 'Only {site} can be used as a fill-in.';
  if (finalText(t, 'A site name of ordinary length here').length > TEXT_MAX) return `Keep it under ${TEXT_MAX} characters with the site name and the opt-out line.`;
  return '';
}

/** Sites whose name holds every word typed, the picked ones left out. */
export function findSites(sites: TextSite[], words: string, picked: string[], limit = 8): TextSite[] {
  const want = words.toLowerCase().split(/\s+/).filter(Boolean);
  if (!want.length) return [];
  return sites.filter(s => !picked.includes(s.id) && want.every(w => s.name.toLowerCase().includes(w))).slice(0, limit);
}
/** Who can be texted at a site: a number a text can reach, and not off the list. */
export const textable = (p: TextPerson) => !!p.hash && !p.off;

export type Picked = Record<string, string[]>;   // site id -> the hashes ticked there
/** One text per person however many picked sites list them: the first site that has them keeps them. */
export function sendPlan(order: string[], picked: Picked, people: Record<string, TextPerson[]>): {picks: {site: string; hashes: string[]}[]; texts: number; sites: number} {
  const seen = new Set<string>(), picks: {site: string; hashes: string[]}[] = [];
  for (const site of order) {
    const here = (people[site] ?? []).filter(textable).map(p => p.hash);
    const hashes = (picked[site] ?? []).filter(h => here.includes(h) && !seen.has(h));
    hashes.forEach(h => seen.add(h));
    if (hashes.length) picks.push({site, hashes});
  }
  return {picks, texts: seen.size, sites: picks.length};
}

const STATE: Record<string, string> = {sent: 'Sent', failed: 'Not sent', off: 'Skipped: off the list', already: 'Already in this send', recent: 'Skipped: texted in the last 10 minutes',
  cap: 'Skipped: today\u2019s limit reached', unknown: 'Not known: Dialpad did not answer'};
export const stateWords = (s: string) => STATE[s] ?? 'Not sent';
export function resultLine(rows: TextResult[]): string {
  const n = (s: string) => rows.filter(r => r.state === s).length, sent = n('sent'), skipped = n('off') + n('recent') + n('already') + n('cap'), bad = n('failed'), unsure = n('unknown');
  const parts = [`${sent} sent`];
  if (skipped) parts.push(`${skipped} skipped`);
  if (bad) parts.push(`${bad} not sent`);
  if (unsure) parts.push(`${unsure} not known`);
  return parts.join(', ') + '.';
}

/** The diagnostic is never shown as raw JSON. Select fixed labels and bounded numeric counts only. */
const diagnosticFields = ['items','cursor','webhooks','subscriptions','results','data','error','message','status','count','total'] as const;
const diagnosticTypes = ['absent','array','null','object','string','boolean','number','undefined'] as const;
const diagnosticLists = ['items','webhooks','subscriptions','results','data','root'] as const;
const diagnosticStops: Record<string,string> = {explicit_end:'Explicit end of list',missing_cursor:'Cursor absent; list not proven complete',invalid_cursor:'Invalid cursor',repeated_cursor:'Repeated cursor',page_limit:'Page limit reached',http_error:'Provider refused request',not_json:'Not JSON',unexpected_root:'Unexpected envelope',request_failed:'Request failed'};
const diagnosticObject = (v:unknown):Record<string,unknown>|null => v && typeof v==='object' && !Array.isArray(v) ? v as Record<string,unknown> : null;
const diagnosticCount=(v:unknown): v is number|null => v===null || typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=1_000_000;
const listed = (choices: readonly string[], v:unknown):v is string => typeof v==='string'&&choices.includes(v);
export function providerDiagnosticLines(value: unknown):string[]|null {
  const r=diagnosticObject(value);
  if (!r || r.ok!==true || r.diagnosticOnly!==true || typeof r.exactOfficeTargetVerified!=='boolean') return null;
  const lines=[r.exactOfficeTargetVerified?'Office line target: verified':'Office line target: not verified'];
  for (const [key,label] of [['webhooks','Webhooks'],['subscriptions','SMS subscriptions']] as const) {
    const list=diagnosticObject(r[key]);
    if(!list||typeof list.stop!=='string'||!Object.hasOwn(diagnosticStops,list.stop)||!Array.isArray(list.pages)||list.pages.length>6)return null;
    lines.push(label+': '+diagnosticStops[list.stop]);
    for(const [i,raw] of list.pages.entries()){
      const page=diagnosticObject(raw);
      if(!page||typeof page.status!=='number'||!Number.isInteger(page.status)||page.status<100||page.status>599)return null;
      lines.push('Page '+(i+1)+' · HTTP '+page.status);
      if(page.summary===undefined)continue;
      const x=diagnosticObject(page.summary), shape=diagnosticObject(x?.shape);
      if(!x||!shape||!listed(diagnosticTypes,x.rootType)||!listed([...diagnosticTypes,'empty','nonempty'],x.cursorState)||!diagnosticCount(x.otherKeyCount)||!Array.isArray(x.lists)||x.lists.length!==diagnosticLists.length)return null;
      if(diagnosticFields.some(k=>!listed(diagnosticTypes,shape[k])))return null;
      lines.push('Envelope: '+x.rootType+'; cursor: '+x.cursorState+'; other fields: '+(x.otherKeyCount??'unknown'));
      lines.push(diagnosticFields.map(k=>k+'='+shape[k]).join(' · '));
      for(const [j,rawList] of x.lists.entries()){
        const row=diagnosticObject(rawList);
        if(!row||row.key!==diagnosticLists[j]||!diagnosticCount(row.count)||!diagnosticCount(row.exactMatches)||!diagnosticCount(row.unidentifiable))return null;
        if(row.count===null){if(row.exactMatches!==null||row.unidentifiable!==null)return null;continue;}
        if(row.exactMatches===null||row.unidentifiable===null||row.exactMatches+row.unidentifiable>row.count)return null;
        lines.push(row.key+': '+row.count+' rows; '+row.exactMatches+' exact matches; '+row.unidentifiable+' unidentifiable');
      }
    }
  }
  return lines;
}
