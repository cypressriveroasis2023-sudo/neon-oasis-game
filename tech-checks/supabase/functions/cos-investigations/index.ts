import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { handler } from './api.ts';
import { step } from './process.ts';
import { nativeShadow } from './nativeReviewService.ts';
import { gatherSources } from './sources.ts';
import { acquireArchive, acquireMedia, ensurePlayback, searchRecording, verifyDecoder } from './media.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
async function run() {
  const { data: j, error } = await db.rpc('cos_investigation_claim');
  if (error) throw error;
  if (!j) return { idle: true };
  const patch = await step(db, j, {
    selected: async (client, id, revision) => {
      const { data, error } = await client.rpc('cos_investigation_selected_v1', { p_job:id, p_revision:revision });
      if (error || !Array.isArray(data)) throw Error('Saved evidence check unavailable');
      return data;
    },
    sources: gatherSources,
    search: searchRecording,
    capture: acquireMedia,
    archive: acquireArchive,
  });
  const r = await db.from('cos_investigations').update({ ...patch, lease_until: null, attempts: 0 })
    .eq('id', j.id).eq('revision', j.revision).eq('status', 'running').select('revision').maybeSingle();
  if (r.error) throw r.error;
  return { advanced: !!r.data };
}
async function probe() {
  return {
    decoder: await verifyDecoder(),
    watchfulConfigured: !!Deno.env.get('WATCHFUL_BOT_EMAIL') && !!Deno.env.get('WATCHFUL_BOT_PASSWORD'),
    bucketPrivate: (await db.storage.getBucket('cos-investigations')).data?.public === false,
  };
}
// A verified scheduler can stage one lossless copy for a bound active owner.
// Only the case supplies the source key. Never edit a case, revision or draft.
async function repairPlayback(caseId: string, entryId: string, revision?: number) {
  const { data: j, error } = await db.from('cos_investigations')
    .select('id,owner_id,revision,work').eq('id', caseId).is('approved_at', null).maybeSingle();
  if (error || !j || (revision !== undefined && j.revision !== revision)) return null;
  const { data: bound } = await db.from('cos_investigator_owner').select('user_id')
    .eq('user_id', j.owner_id).maybeSingle();
  if (bound?.user_id !== j.owner_id) return null;
  const { data: profile } = await db.from('profiles').select('role,active,archived_at')
    .eq('user_id', j.owner_id).maybeSingle();
  if (profile?.role !== 'owner' || !profile.active || profile.archived_at) return null;
  const entry = j.work?.evidence?.find((e: { id: string }) => e.id === entryId);
  if (!entry?.path || !entry.sha256) return null;
  const result = await ensurePlayback(db, j.id, entry.path, entry.sha256, j.revision);
  return result && { ...result, revision: j.revision, entryId };
}
Deno.serve(handler({ db, run, probe, repairPlayback, nativeReviewShadow:()=>nativeShadow(db,k=>Deno.env.get(k)) }));
