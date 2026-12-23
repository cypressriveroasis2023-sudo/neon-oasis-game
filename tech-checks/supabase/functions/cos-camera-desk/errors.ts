/** Safe errors for the browser and structured diagnostics. Never log stored credentials, headers or stream URLs. */
export function cameraFailure(error: unknown): {code: string; message: string} {
  const m = String((error as Error)?.message || error);
  // An authentication refusal is different from a refused network connection.
  if (/login refused|digest|auth failed|->\s*401/i.test(m)) return {code: 'CAMERA_AUTH_REFUSED', message: 'The camera refused the stored COS login.'};
  if (/no stored camera login/i.test(m)) return {code: 'CAMERA_LOGIN_MISSING', message: 'COS has no stored camera login.'};
  if (/timed? ?out|abort|time budget/i.test(m)) return {code: 'CAMERA_TIMEOUT', message: 'The camera request timed out. Its recording status is still unknown; try a shorter window.'};
  if (/refused|unreachable|connect/i.test(m)) return {code: 'CAMERA_UNREACHABLE', message: 'The camera connection could not be reached. Its recordings have not been checked.'};
  if (/would not list its recordings/i.test(m)) return {code: 'RECORDING_LIST_FAILED', message: 'The camera did not return a usable recording list. This does not mean it has no recordings.'};
  if (/blocked/i.test(m)) return {code: 'CAMERA_ROUTE_UNAVAILABLE', message: 'COS has no approved route for this camera request.'};
  return {code: 'CAMERA_REQUEST_FAILED', message: 'COS could not complete this camera request. Its recordings have not been verified.'};
}
