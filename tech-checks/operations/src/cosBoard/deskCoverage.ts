import type {DeskSegment} from '../cameraDesk';

type Interval = {begin: number; end: number};

/**
 * Camera Desk asks in six-hour pages. A recording can span pages, overlap
 * others, or extend beyond the selected window. Motion is itself footage.
 * Gaps mean "not listed" and remain unverified if the search was incomplete.
 */
export function deskCoverage(segments: readonly DeskSegment[], begin: number, end: number) {
  if (!Number.isFinite(begin) || !Number.isFinite(end) || end <= begin) {
    throw new RangeError('Select a valid recording window.');
  }
  const clipped = segments
    .filter(s => Number.isFinite(s.begin) && Number.isFinite(s.end))
    .map(s => ({begin: Math.max(begin, s.begin), end: Math.min(end, s.end), motion: s.motion}))
    .filter(s => s.end > s.begin)
    .sort((a, b) => a.begin - b.begin || a.end - b.end);

  const recorded: Interval[] = [], motion: Interval[] = [], gaps: Interval[] = [];
  for (const s of clipped) {
    const last = recorded.at(-1);
    if (last && s.begin <= last.end) last.end = Math.max(last.end, s.end);
    else recorded.push({begin: s.begin, end: s.end});

    // Keep individual motion markers even inside a continuous recording.
    const previous = motion.at(-1);
    if (s.motion && (previous?.begin !== s.begin || previous.end !== s.end)) {
      motion.push({begin: s.begin, end: s.end});
    }
  }

  let cursor = begin, recordedSeconds = 0;
  for (const interval of recorded) {
    if (cursor < interval.begin) gaps.push({begin: cursor, end: interval.begin});
    recordedSeconds += interval.end - interval.begin;
    cursor = interval.end;
  }
  if (cursor < end) gaps.push({begin: cursor, end});
  return {recorded, motion, gaps, recordedSeconds, gapSeconds: end - begin - recordedSeconds};
}
