// Called only for conflicting signals or an explicit unit check. A direct
// connection can keep a verified frame usable for five minutes. Request its
// replacement on the first sweep after 165s, allowing for a delayed sweep and
// the camera round trip. The decision about freshness stays with the reader.
export function frameClaimSeconds(prior: string | null, manual: boolean, now: number): number | null {
  if (manual) return 15;
  const taken = prior ? Date.parse(prior) : NaN;
  // With no confirmed photo, retain the longer delay between failed attempts.
  if (!Number.isFinite(taken) || taken > now) return 270;
  return now - taken < 165_000 ? null : 165;
}
