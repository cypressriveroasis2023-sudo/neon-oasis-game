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

// James, 28 Dec 2026 (Spotter 222: "If it's firm it's down"): "No route to host" is the site's router answering that
// nothing is there at the camera's address, so it is a miss like a refusal or a timeout. "Network is unreachable" is
// COS's own side and is still never a miss. Down still needs two misses in a row and Star4Live offline.
export function noAnswer(error: unknown): boolean {
  return /connection refused|timed out|no route to host|host is unreachable/i.test(String(error));
}
