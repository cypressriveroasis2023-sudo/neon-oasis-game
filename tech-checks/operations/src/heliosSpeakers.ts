// Helios IP speaker check (James, 3 Dec 2026): every Helios has an IP speaker on port 1700 (inside 192.168.10.17).
// Tech Check's cos-helios-speaker-check opens a connection to it every 30 minutes; this reads the latest result.
// Owner and IT only. Best-effort: when it cannot be read, the card says nothing about the speaker.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-helios-speaker-check';
/** Checks run every 30 minutes; two missed runs and the reading is no longer called current. */
export const SPEAKER_FRESH_MS = 75 * 60 * 1000;
export const SPEAKER_PORT = 1700;
export type Speaker = {unit: string; ip: string; ok: boolean; at: string; lastOk?: string; ms?: number};
export type SpeakersResult = {ok: true; speakers: Speaker[]} | {ok: false};

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const time = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : undefined;

export function parseSpeakers(value: unknown): Speaker[] {
  const list = value && typeof value === 'object' && Array.isArray((value as any).speakers) ? (value as any).speakers as any[] : null;
  if (!list) throw Error('Speaker checks unavailable');
  return list.flatMap((s): Speaker[] => {
    const unit = typeof s?.unit === 'string' ? s.unit.trim().slice(0, 80) : '', at = time(s?.at);
    if (!/^helios\b/i.test(unit) || !at || typeof s.ip !== 'string' || !IPV4.test(s.ip) || typeof s.ok !== 'boolean') return [];
    return [{unit, ip: s.ip, ok: s.ok, at, lastOk: time(s.lastOk), ms: typeof s.ms === 'number' && Number.isFinite(s.ms) ? Math.round(s.ms) : undefined}];
  });
}

export async function readSpeakers(fetcher: typeof fetch = fetch, token?: string | null): Promise<SpeakersResult> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false};
    const response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify({action: 'read'}), cache: 'no-store'});
    if (response.status !== 200) return {ok: false};
    return {ok: true, speakers: parseSpeakers(await response.json())};
  } catch { return {ok: false}; }
}
