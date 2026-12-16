import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { handler } from './api.ts';
import { step } from './process.ts';
import { gatherSources } from './sources.ts';
import { acquireArchive, acquireMedia, searchRecording, verifyDecoder } from './media.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
async function run() {
  const { data: j, error } = await db.rpc('cos_investigation_claim');
  if (error) throw error;
  if (!j) return { idle: true };
  const patch = await step(db, j, {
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
Deno.serve(handler({ db, run, probe }));
