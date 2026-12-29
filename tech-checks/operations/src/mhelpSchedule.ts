// Today's mHelpDesk schedule for the wall board: the tech, the job, and what they are doing (James, 3 Dec 2026).
// Read-only and best-effort, outside the main request path like the Victron extras: no answer here can sign anyone
// out, and when it cannot be read the board simply has no schedule screen. The Operations function
// cos-mhelp-schedule saves the day from mHelpDesk four times an hour; this only reads what it saved.
import {readParentAccessToken} from './cosPowerAlarms';

export type TicketStatus = 'ready_ops' | 'ready_billing' | 'closed' | 'cancelled' | 'open' | 'other' | 'unverified';
export type ScheduleJob = {
  id: string; start: number; end: number; allDay: boolean; tech: string | null; site: string; customer: string | null;
  job: string; stage: 'scheduled' | 'done' | 'return' | 'withdrawn'; what: string | null; place: string | null; ticket: string | null; ticketStatus?: TicketStatus;
};
export type Schedule = {day: string; readAt: number | null; jobs: ScheduleJob[]; lastAttemptAt: number | null; lastReason: string | null};

const URL_ = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-mhelp-schedule';
const TICKET_STATUSES = new Set(['ready_ops','ready_billing','closed','cancelled','open','other','unverified']);
const STAGES = new Set(['scheduled', 'done', 'return', 'withdrawn']);
const str = (v: unknown, n: number) => typeof v === 'string' && v.length <= n && !/[\x00-\x1f\x7f<>]/.test(v) ? v : undefined;
const opt = (v: unknown, n: number) => v === null || v === undefined ? null : str(v, n);
const time = (v: unknown) => v === null || v === undefined ? null : typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : undefined;

/** Strict: anything odd means no schedule, never a half-read one. */
export function parseSchedule(value: unknown): Schedule | null {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v !== 'object' || v.contract !== 'cos-mhelp-schedule-v1' || typeof v.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.day)
    || !Array.isArray(v.jobs) || v.jobs.length > 200) return null;
  const readAt = time(v.readAt), lastAttemptAt = time(v.lastAttemptAt), lastReason = opt(v.lastReason, 40);
  if (readAt === undefined || lastAttemptAt === undefined || lastReason === undefined) return null;
  const jobs: ScheduleJob[] = [];
  for (const raw of v.jobs) {
    const j = raw as Record<string, unknown> | null;
    if (!j || typeof j !== 'object') return null;
    const job = {id: str(j.id, 20), start: time(j.start), end: time(j.end), allDay: j.allDay === true, tech: opt(j.tech, 120), site: str(j.site, 120),
      customer: opt(j.customer, 120), job: str(j.job, 60), stage: STAGES.has(String(j.stage)) ? j.stage as ScheduleJob['stage'] : undefined,
      what: opt(j.what, 160), place: opt(j.place, 60), ticket: opt(j.ticket, 20),
      ticketStatus: TICKET_STATUSES.has(String(j.ticketStatus)) ? j.ticketStatus as TicketStatus : 'unverified' as const};
    if (Object.values(job).includes(undefined) || job.start === null || job.end === null) return null;
    jobs.push(job as ScheduleJob);
  }
  return {day: v.day, readAt, jobs, lastAttemptAt, lastReason};
}

export async function readSchedule(fetcher: typeof fetch = fetch, token?: string | null): Promise<Schedule | null> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return null;
    const response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'read'}), cache: 'no-store'});
    if (!response.ok) return null;
    return parseSchedule(await response.json());
  } catch { return null; }
}
