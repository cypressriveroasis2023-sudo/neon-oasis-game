// Exact, non-overlapping local holiday phase boundaries.
// Inputs are instants in epoch milliseconds, converted by the caller.
export type HolidayWindowPhase = 'apply' | 'restore';
export function holidayWindowDue(phase: HolidayWindowPhase, now: number, start: number, end: number, withdrawn = false, restoreUntil = Infinity): boolean {
  if (!Number.isFinite(now) || !Number.isFinite(start) || !Number.isFinite(end) ||
      start >= end || Number.isNaN(restoreUntil)) return false;
  if (phase === 'apply') return !withdrawn && now >= start && now < end;
  // Withdrawal is only passed by restore callers that found an outstanding
  // recorded apply and an explicit changed customer response.
  return (withdrawn || now >= end) && now < restoreUntil;
}

// A scoped restore must never treat another customer's omitted unit as
// having withdrawn. "chosen" is the already scoped closed-response set.
export function outstandingWithdrawals(
  chosen: string[], outstanding: {unit_key: unknown}[], onlyUnits: string[] | null
): string[] {
  const closed = new Set(chosen);
  const allowed = onlyUnits ? new Set(onlyUnits) : null;
  return [...new Set(outstanding.map(x => String(x.unit_key ?? '').trim().toUpperCase())
    .filter(k => k && !closed.has(k) && (!allowed || allowed.has(k))))];
}
