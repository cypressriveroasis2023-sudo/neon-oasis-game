// sched_span_v1 labels the ending day only when a window reaches or crosses midnight.
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const day = '(' + days.join('|') + ')';
const clock = '((?:[1-9]|1[0-2]):[0-5][0-9] [AP]M)';
const windowPattern = new RegExp('^' + day + ' ' + clock + ' to (?:' + day + ' )?' + clock + '$');

function dayLabel(selected: Set<string>): string {
  if (selected.size === days.length) return 'Every day';
  const ranges: string[] = [];
  for (let i = 0; i < days.length; i++) {
    if (!selected.has(days[i])) continue;
    const start = days[i];
    while (selected.has(days[i + 1])) i++;
    ranges.push(start === days[i] ? start : start + '–' + days[i]);
  }
  return ranges.join(', ');
}

export function groupScheduleTimes(spans: string[]): string[] {
  const groups = new Map<string, Set<string>>();
  const rows: (string | {times: string; days: Set<string>})[] = [];
  for (const span of spans) {
    // The weekly range starts at Sunday midnight and can end exactly one week later.
    if (span === 'Sun 12:00 AM to Sun 12:00 AM') {
      rows.push('Every day · All day');
      continue;
    }
    const match = windowPattern.exec(span);
    if (!match) {
      rows.push(span);
      continue;
    }
    const [, startDay, start, endDay, end] = match;
    const nextDay = days[(days.indexOf(startDay) + 1) % days.length];
    if (endDay && (endDay !== nextDay || end !== '12:00 AM')) {
      // Keep both endpoints for overnight and multi-day ranges.
      rows.push(span);
      continue;
    }
    const times = endDay && start === '12:00 AM' ? 'All day' : start + ' – ' + (endDay ? 'midnight' : end);
    let selected = groups.get(times);
    if (!selected) {
      selected = new Set();
      groups.set(times, selected);
      rows.push({times, days: selected});
    }
    selected.add(startDay);
  }
  return rows.map(row => typeof row === 'string' ? row : dayLabel(row.days) + ' · ' + row.times);
}

export function scheduleDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return minutes + ' min';
  return hours + ' hr' + (remainder ? ' ' + remainder + ' min' : '');
}
