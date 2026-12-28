// The Text customers screen's calls (More > Text customers). Tech Check cos-text-blast checks the caller's own sign-in:
// the Owner only. A send names a site and a person, never a phone number; the server reads the number from Watchful
// or from the Stages call list it keeps.
import {readParentAccessToken} from './cosPowerAlarms';
import {parseOptouts, parsePeople, parseRecent, parseReplies, parseResults, parseSetup, providerDiagnosticLines, type TextOptout, type TextPerson, type TextReplies, type TextResult, type TextSetup} from './textBlast';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-text-blast';
export type TextAnswer<T> = {ok: true; data: T} | {ok: false; error: string; status: number};

async function call(body: Record<string, unknown>, ms = 30000): Promise<TextAnswer<unknown>> {
  try {
    const access = await readParentAccessToken();
    if (!access) return {ok: false, error: 'Sign in to COS to continue.', status: 401};
    const r = await fetch(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(ms)});
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) return {ok: false, error: typeof j?.error === 'string' ? j.error.slice(0, 240) : r.status === 404 ? 'Texting is not switched on yet.' : `Texting did not answer (${r.status}).`, status: r.status};
    return {ok: true, data: j};
  } catch { return {ok: false, error: 'No connection. Nothing was confirmed sent; check Recent before trying again.', status: 0}; }
}

export async function readTextSetup(): Promise<TextAnswer<TextSetup>> {
  const r = await call({action: 'setup'}, 45000);
  if (!r.ok) return r;
  const data = parseSetup(r.data);
  return data ? {ok: true, data} : {ok: false, error: 'Texting came back in a shape COS does not know.', status: 200};
}
export async function readTextPeople(sites: string[]): Promise<TextAnswer<Record<string, TextPerson[]>>> {
  const r = await call({action: 'contacts', sites});
  return r.ok ? {ok: true, data: parsePeople(r.data)} : r;
}
export async function sendTexts(send: {request: string; from: string; template: string; text: string; picks: {site: string; hashes: string[]}[]}): Promise<TextAnswer<{results: TextResult[]; recent: TextSetup['recent']}>> {
  const r = await call({action: 'send', ...send}, 140000);
  return r.ok ? {ok: true, data: {results: parseResults(r.data), recent: parseRecent((r.data as {recent?: unknown}).recent)}} : r;
}
export async function setTextOptout(o: {on: boolean; hash?: string; last4?: string; phone?: string; label?: string; reason?: string}): Promise<TextAnswer<TextOptout[]>> {
  const r = await call({action: 'optout', ...o});
  return r.ok ? {ok: true, data: parseOptouts((r.data as {optouts?: unknown}).optouts)} : r;
}
/** One text of the message to the Owner's own test number. The server knows the number; this call cannot name one. */
export async function sendTestText(t: {from: string; text: string}): Promise<TextAnswer<{sent: boolean; last4: string; error: string}>> {
  const r = await call({action: 'test', ...t}, 45000);
  if (!r.ok) return r;
  const j = (r.data as {test?: {state?: unknown; last4?: unknown; error?: unknown}}).test;
  return j ? {ok: true, data: {sent: j.state === 'sent', last4: typeof j.last4 === 'string' ? j.last4.slice(0, 4) : '', error: typeof j.error === 'string' ? j.error.slice(0, 200) : ''}} : {ok: false, error: 'The test came back in a shape COS does not know.', status: 200};
}
/** What customers texted back. `replies_on` has COS set Dialpad up to post incoming texts to it; `replies_off` removes that. */
export async function textReplies(action: 'replies' | 'replies_on' | 'replies_off' | 'reply_done', id?: number): Promise<TextAnswer<TextReplies>> {
  const r = await call(action === 'reply_done' ? {action, id} : {action}, 60000);
  if (!r.ok) return r;
  const data = parseReplies((r.data as {replies?: unknown}).replies);
  return data ? {ok: true, data} : {ok: false, error: 'The replies came back in a shape COS does not know.', status: 200};
}

/** Owner-only read. Discard unverified response values, including provider error strings. */
export async function readProviderDiagnostic():Promise<TextAnswer<string[]>> {
  const r=await call({action:'reply_provider_diagnostic'}, 135000);
  if(!r.ok)return {ok:false,error:r.status===401||r.status===403?'Owner sign-in is required.':'Provider diagnostic could not be read.',status:r.status};
  const lines=providerDiagnosticLines(r.data);
  return lines?{ok:true,data:lines}:{ok:false,error:'Provider diagnostic returned an unrecognized result.',status:200};
}
