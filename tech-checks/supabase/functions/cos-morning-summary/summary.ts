// What the morning summary says. Pure, so it can be tested without a server.
export type Row = { unit: string; cameras: number; since: string | null; router: string | null };
export type Data = { down: Row[]; older: Row[] };

export const centralHour = (now: Date) =>
  Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: '2-digit', hourCycle: 'h23' }).format(now));
export const centralDay = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(now);
const when = (value: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));

function line(r: Row): string {
  const parts = [r.cameras + (r.cameras === 1 ? ' camera' : ' cameras')];
  if (r.since) parts.push('since ' + when(r.since));
  if (r.router === 'offline') parts.push('router offline');
  else if (r.router === 'online') parts.push('router online');
  return '- ' + r.unit + ': ' + parts.join(', ');
}
const units = (n: number) => n + (n === 1 ? ' unit' : ' units');

export function message(data: Data, now: Date) {
  const { down, older } = data;
  const title = down.length ? 'COS morning: ' + units(down.length) + ' down' : 'COS morning: nothing down';
  const names = down.slice(0, 5).map(r => r.unit).join(', ') + (down.length > 5 ? ' and ' + (down.length - 5) + ' more' : '');
  const push = (down.length ? names + '.' : 'No camera is down in the COS log.') + (older.length ? ' ' + older.length + ' older to check. Full list in your email.' : '');
  const text = [
    'COS morning summary, ' + when(now.toISOString()) + ' Central.',
    '',
    down.length ? 'DOWN NOW (' + units(down.length) + ', newest first)' : 'DOWN NOW: none',
    ...down.map(line),
    ...(older.length ? ['', 'ALSO NOT ANSWERING ON OLDER RECORDS (' + units(older.length) + ', oldest first)', ...older.map(line)] : []),
    '',
    'This comes from COS\u2019s camera records. The Board can count differently. Alarm counts are not included.',
  ].join('\n');
  return { title, push, text };
}
