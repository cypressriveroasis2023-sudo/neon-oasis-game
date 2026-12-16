// Recon pictures for the video wall (13 Dec 2026). Recon detectors send a photo with their Routine Check (RP) and alarm
// (BA) events; the Reconeyez webhook keeps each event and moves the photo into the private archive bucket
// camera-event-archives. Here we only read: the newest event with a photo per detector, and that photo as JPEG.
import { restoreReconPayload } from '../_shared/reconEventArchive.ts';

export type ReconPic = { id: number; device: string; name: string; unit: string; at: string; kind: string; battery: number | null; signal: number | null };

/** The newest event with a photo for each Recon detector in the last `hours`. */
export async function reconWall(db: any, hours: number): Promise<ReconPic[]> {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const best = new Map<string, ReconPic>();
  for (let off = 0; off < 6000; off += 1000) {
    const { data, error } = await db.from('camera_integration_events')
      .select('id,external_device_id,event_type,received_at,observed_at,dev:payload->device_info,summary:payload->>event_summary')
      .eq('provider', 'reconeyez').in('event_type', ['RP', 'BA']).gte('received_at', since)
      .not('payload->cos_private_archive', 'is', null)
      .order('received_at', { ascending: false }).range(off, off + 999);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as any[]) {
      const key = String(r.external_device_id ?? r.dev?.guid ?? '');
      if (!key || best.has(key)) continue;
      const d = r.dev ?? {};
      const unit = String(d.area ?? (String(r.summary ?? '').match(/ in '([^']+)'/) ?? [])[1] ?? '').slice(0, 120);
      best.set(key, { id: Number(r.id), device: key.slice(0, 40), name: String(d.name ?? key).slice(0, 80), unit,
        at: String(r.observed_at ?? r.received_at), kind: r.event_type === 'BA' ? 'alarm' : 'routine',
        battery: Number.isFinite(Number(d.battery_percentage)) ? Number(d.battery_percentage) : null,
        signal: Number.isFinite(Number(d.signal_strength_dbm)) ? Number(d.signal_strength_dbm) : null });
    }
    if ((data ?? []).length < 1000) break;
  }
  return [...best.values()].sort((a, b) => a.unit.localeCompare(b.unit, undefined, { numeric: true }) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** The photo of one Reconeyez event, as JPEG bytes, or null. */
export async function reconPicture(db: any, id: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!(id > 0)) return null;
  const { data } = await db.from('camera_integration_events').select('id,provider,payload->cos_private_archive').eq('id', id).maybeSingle();
  const marker = (data as any)?.cos_private_archive;
  if (!data || (data as any).provider !== 'reconeyez' || !marker) return null;
  const p = await restoreReconPayload(db, marker);
  const list = Array.isArray(p.binary) ? p.binary : [];
  const jpg = list.find((b: any) => /jpe?g/i.test(String(b?.type ?? '')) && typeof b?.data === 'string') ?? list.find((b: any) => typeof b?.data === 'string');
  if (!jpg) return null;
  const bytes = Uint8Array.from(atob(jpg.data), (c) => c.charCodeAt(0));
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes : null;
}
