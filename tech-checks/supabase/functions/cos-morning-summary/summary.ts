// What the morning summary says: field units only, grouped by what to do. Pure, so it can be tested without a server.
export type Row = { unit: string; cameras: number; total: number; since: string | null; router: string | null; customer: string | null; address: string | null };
export type Data = { units: Row[]; shop: number };

export const centralHour = (now: Date) =>
  Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: '2-digit', hourCycle: 'h23' }).format(now));
export const centralDay = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(now);
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', ...o }).format(d);

export const GROUPS = [
  { key: 'offline', title: 'Send a tech', todo: 'Router is offline too. Check power, battery and SIM.' },
  { key: 'online', title: 'Check the camera', todo: 'Router is online. Reboot the camera, then check its power and cable.' },
  { key: 'other', title: 'Check the unit', todo: 'No router reading. Open the unit in COS and check it.' },
] as const;
const groupOf = (r: Row) => r.router === 'offline' ? 'offline' : r.router === 'online' ? 'online' : 'other';

/** "SPOTTER247" and "SNIPER 2 347" as people write them. */
export function unitName(key: string): string {
  return key.replace(/^([A-Za-z]+)(\d)/, '$1 $2').replace(/^SOLARSPOTTER/i, 'Solar Spotter')
    .replace(/\b([A-Z])([A-Z]+)\b/g, (_, a, b) => a + b.toLowerCase()).replace(/^Sniper (\d) (\d+)$/, 'Sniper $1-$2');
}
export function ago(since: string | null, now: Date): string {
  if (!since) return 'time not known';
  const at = new Date(since), mins = Math.max(0, Math.round((now.getTime() - at.getTime()) / 60000));
  const span = mins < 60 ? mins + ' min' : mins < 2880 ? Math.round(mins / 60) + ' hr' : Math.floor(mins / 1440) + ' days';
  return span + ' (since ' + fmt(at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ')';
}
const cameras = (r: Row) => r.total > 1 ? r.cameras + ' of ' + r.total + ' cameras down' : 'camera down';
const esc = (v: string) => v.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const units = (n: number) => n + (n === 1 ? ' field unit needs attention' : ' field units need attention');

export function message(data: Data, now: Date) {
  const all = data.units;
  const title = all.length ? 'COS morning: ' + units(all.length) : 'COS morning: all field units answering';
  const groups = GROUPS.map(g => ({ ...g, rows: all.filter(r => groupOf(r) === g.key) })).filter(g => g.rows.length);
  const push = all.length ? groups.map(g => g.title + ': ' + g.rows.length).join('. ') + '. Newest: ' + unitName(all[0].unit) + '.' : 'Nothing is down in the field.';
  const day = fmt(now, { weekday: 'long', month: 'long', day: 'numeric' });
  const foot = (data.shop ? data.shop + ' shop units are also offline and are not listed. ' : '') + 'From COS camera records; the Board can count differently.';

  const text = ['COS morning summary, ' + day, title.replace('COS morning: ', ''), '',
    ...groups.flatMap(g => [g.title.toUpperCase() + ' (' + g.rows.length + ')', g.todo, '',
      ...g.rows.flatMap(r => [unitName(r.unit) + ' - ' + cameras(r) + ', ' + ago(r.since, now),
        ...(r.customer ? ['  ' + r.customer] : []), ...(r.address ? ['  ' + r.address] : []), ''])]),
    foot].join('\n');

  const unitHtml = (r: Row) => '<tr><td style="padding:14px 16px;border-bottom:1px solid #e5e5e5">'
    + '<div style="font-size:18px;font-weight:700;color:#111">' + esc(unitName(r.unit)) + '</div>'
    + '<div style="font-size:14px;color:#b3141b;font-weight:600;margin-top:2px">' + esc(cameras(r) + ' · ' + ago(r.since, now)) + '</div>'
    + (r.customer ? '<div style="font-size:15px;color:#222;margin-top:6px">' + esc(r.customer) + '</div>' : '')
    + (r.address ? '<div style="font-size:14px;margin-top:2px"><a style="color:#555" href="https://maps.google.com/?q=' + encodeURIComponent(r.address) + '">' + esc(r.address) + '</a></div>' : '')
    + '</td></tr>';
  const groupHtml = groups.map(g => '<tr><td style="padding:18px 16px 10px;background:#f6f6f6;border-left:5px solid #c8102e">'
    + '<div style="font-size:17px;font-weight:800;color:#111;text-transform:uppercase">' + esc(g.title) + ' (' + g.rows.length + ')</div>'
    + '<div style="font-size:14px;color:#444;margin-top:4px">' + esc(g.todo) + '</div></td></tr>' + g.rows.map(unitHtml).join('')).join('');
  const html = '<!doctype html><html><body style="margin:0;padding:0;background:#ececec;font-family:Arial,Helvetica,sans-serif">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#fff">'
    + '<tr><td style="background:#0b0b0b;border-bottom:5px solid #c8102e;padding:18px 16px">'
    + '<div style="font-size:13px;letter-spacing:2px;font-weight:800;color:#ff4b55">CAMERAS ONSITE</div>'
    + '<div style="font-size:24px;font-weight:800;color:#fff;margin-top:6px">' + esc(all.length ? units(all.length) : 'All field units answering') + '</div>'
    + '<div style="font-size:14px;color:#bbb;margin-top:4px">' + esc(day) + '</div></td></tr>'
    + groupHtml
    + '<tr><td style="padding:16px;font-size:12px;color:#777">' + esc(foot) + '</td></tr></table></body></html>';
  return { title, push, text, html };
}
