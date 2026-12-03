/** One way to print a time across COS (fix list, James 3 Dec): the board's own form, in Central time.
 * Within the last 6 days "Thu 9:03 AM"; older "Dec 3, 9:03 AM". Anything unreadable prints the fallback. */
const TZ = 'America/Chicago';
const day = new Intl.DateTimeFormat('en-US', {weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: TZ});
const date = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ});
export function cosTime(value: string | number | Date | null | undefined, fallback = 'Not recorded', now = Date.now()): string {
  if (value === null || value === undefined || value === '') return fallback;
  const ms = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return fallback;
  const age = now - ms;
  return (age >= -36e5 && age < 6 * 864e5 ? day : date).format(new Date(ms));
}
