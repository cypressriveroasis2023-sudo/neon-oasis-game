// Google Drive on the Operations Manager's own account (the same sign-in cos-field-jobs keeps job photos with). Folder "COS Camera Tests".
async function token(): Promise<string> {
  const c = ['TECHCHECK_GOOGLE_CLIENT_ID', 'TECHCHECK_GOOGLE_CLIENT_SECRET', 'TECHCHECK_GOOGLE_REFRESH_TOKEN'].map(n => String(Deno.env.get(n) || ''));
  if (c.some(v => !v)) throw new Error('drive');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c[0], client_secret: c[1], refresh_token: c[2], grant_type: 'refresh_token' }), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('drive');
  return j.access_token;
}
async function api(tok: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: 'Bearer ' + tok, ...(init.headers || {}) }, signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error('drive ' + r.status);
  return r;
}
async function folder(tok: string, name: string, parent: string | null, prop: Record<string, string>): Promise<string> {
  const q = ["mimeType='application/vnd.google-apps.folder'", 'trashed=false', ...Object.entries(prop).map(([k, v]) => `appProperties has { key='${k}' and value='${v.replace(/['\\]/g, '')}' }`), ...(parent ? [`'${parent}' in parents`] : [])];
  const found = await (await api(tok, 'https://www.googleapis.com/drive/v3/files?fields=files(id)&pageSize=1&q=' + encodeURIComponent(q.join(' and ')))).json();
  if (found.files?.[0]?.id) return found.files[0].id;
  return (await (await api(tok, 'https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', appProperties: prop, ...(parent ? { parents: [parent] } : {}) }) })).json()).id;
}
export async function savePhoto(dirId: string | null, dirName: string, file: string, jpeg: Uint8Array) {
  const tok = await token();
  const dir = dirId ?? await folder(tok, dirName, await folder(tok, 'COS Camera Tests', null, { cos: 'camera-tests-root' }), { cos: 'camera-test', test: dirName.replace(/['\\]/g, '').slice(0, 100) });
  const b = 'cos' + crypto.randomUUID().replace(/-/g, '');
  const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: file, parents: [dir] })}\r\n--${b}\r\nContent-Type: image/jpeg\r\n\r\n`, jpeg as BlobPart, `\r\n--${b}--`]);
  const f = await (await api(tok, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body })).json();
  if (typeof f.id !== 'string') throw new Error('drive');
  return { folder: dir, id: f.id as string };
}
export const readPhoto = async (id: string) => new Uint8Array(await (await api(await token(), 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media')).arrayBuffer());
