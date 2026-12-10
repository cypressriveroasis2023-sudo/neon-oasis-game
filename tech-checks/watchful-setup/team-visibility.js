// Temporary presentation setting. Removing the app-shell marker restores team tools;
// the Watchful integration, saved evidence, and owner review are not changed.
export function teamWatchfulPaused(role, root = globalThis.document) {
  return (role === 'it' || role === 'service') &&
    Boolean(root?.getElementById('appView')?.hasAttribute('data-cos-pause-team-watchful'));
}
