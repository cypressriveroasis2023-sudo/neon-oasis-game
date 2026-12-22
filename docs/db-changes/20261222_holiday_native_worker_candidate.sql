-- CANDIDATE ONLY. Do not apply or create cron entries until staged review.
-- Private immutable owner-approved per-camera baseline and persistent recovery journal.
-- No auto-enqueue, no field setting writes and no cron mutation in this migration.
CREATE TABLE app_private.holiday_native_camera_runs_v1 (
  run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_label text NOT NULL, unit_key text NOT NULL, product_id text NOT NULL,
  camera_id bigint NOT NULL, site_label text NOT NULL, connection_revision bigint NOT NULL,
  start_at timestamptz NOT NULL, end_at timestamptz NOT NULL CHECK(end_at>start_at),
  approval jsonb NOT NULL, prepared jsonb NOT NULL,
  approved_by uuid NOT NULL, approved_at timestamptz NOT NULL,
  phase text NOT NULL DEFAULT 'ready' CHECK(phase IN ('ready','applying','active','restoring','restored','held','needs_attention')),
  journal jsonb NOT NULL DEFAULT '{"attempted":[],"applied":[],"restored":[],"error":null,"restoreErrors":[]}'::jsonb,
  revision bigint NOT NULL DEFAULT 0, lease_until timestamptz NOT NULL DEFAULT '-infinity',
  checked_at timestamptz, last_result text, updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(prepared)='object' AND jsonb_typeof(approval)='object'),
  CHECK (prepared #>> '{identity,camera}' IS NOT DISTINCT FROM camera_id::text AND prepared #>> '{identity,unit}' IS NOT DISTINCT FROM unit_key AND prepared #>> '{identity,product}' IS NOT DISTINCT FROM product_id),
  CHECK ((prepared #>> '{window,start}')::numeric IS NOT DISTINCT FROM extract(epoch from start_at)*1000 AND (prepared #>> '{window,end}')::numeric IS NOT DISTINCT FROM extract(epoch from end_at)*1000),
  CHECK (nullif(approval->>'project','') IS NOT NULL AND nullif(approval->>'eventId','') IS NOT NULL AND nullif(approval->>'zone','') IS NOT NULL AND prepared #>> '{window,project}' IS NOT DISTINCT FROM approval->>'project' AND prepared #>> '{window,eventId}' IS NOT DISTINCT FROM approval->>'eventId' AND prepared #>> '{window,zone}' IS NOT DISTINCT FROM approval->>'zone'),
  CHECK (jsonb_typeof(prepared->'baseline') IS NOT DISTINCT FROM 'object' AND jsonb_typeof(prepared->'target') IS NOT DISTINCT FROM 'object' AND prepared->'baseline' ?& ARRAY['intrusionPlan','intrusionLink'] AND prepared->'target' ?& ARRAY['intrusionPlan','intrusionLink']),
  UNIQUE(holiday_label,camera_id,start_at,end_at)
);
ALTER TABLE app_private.holiday_native_camera_runs_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.holiday_native_camera_runs_v1 FROM PUBLIC,anon,authenticated,service_role;
-- One reserved campaign per camera, including failed/unresolved restores.
CREATE UNIQUE INDEX holiday_native_camera_reserved_v1 ON app_private.holiday_native_camera_runs_v1(camera_id)
WHERE phase IN ('ready','applying','active','restoring','needs_attention');
CREATE TABLE app_private.holiday_native_worker_heartbeat_v1(
 source text PRIMARY KEY CHECK(source IN ('apply','restore')), observed_at timestamptz NOT NULL
);
ALTER TABLE app_private.holiday_native_worker_heartbeat_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.holiday_native_worker_heartbeat_v1 FROM PUBLIC,anon,authenticated,service_role;

-- The disabled-by-default gate protects the write boundary as well as approval.
-- Turning it off must stop new/ongoing APPLY requests, but never prevent an
-- independently authorized restoration of a camera the worker already touched.
CREATE TABLE app_private.holiday_native_release_gate_v1(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO app_private.holiday_native_release_gate_v1 VALUES(true,false);
ALTER TABLE app_private.holiday_native_release_gate_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.holiday_native_release_gate_v1 FROM PUBLIC,anon,authenticated,service_role;

-- Service-only exact current product/serial/model/connection proof.
CREATE FUNCTION public.cos_holiday_native_exact_target_v1(p_unit text,p_product text,p_camera bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE out jsonb; ids text[];
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service only' USING ERRCODE='42501'; END IF;
 SELECT array_agg(DISTINCT pid) INTO ids FROM (
   SELECT mhelp_product_id pid FROM app_private.cos_mhelp_unit_link WHERE upper(trim(unit_key))=p_unit
   UNION SELECT mhelp_product_id FROM public.camera_devices WHERE unit_key=p_unit AND activation_state='active' AND monitoring_enabled AND NOT coalesce(do_not_use,false)
 ) x WHERE nullif(pid,'') IS NOT NULL;
 IF ids IS NULL OR cardinality(ids)<>1 OR ids[1]<>p_product THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM app_private.cos_mhelp_unit_link WHERE mhelp_product_id=p_product AND upper(trim(unit_key))<>p_unit)
 OR EXISTS(SELECT 1 FROM public.camera_devices WHERE mhelp_product_id=p_product AND unit_key<>p_unit AND activation_state='active' AND monitoring_enabled AND NOT coalesce(do_not_use,false)) THEN RETURN NULL; END IF;
 IF (SELECT count(*) FROM app_private.cos_mhelp_field_list WHERE mhelp_product_id=p_product AND placement='FIELD' AND lifecycle='UNFLAGGED' AND coalesce(hold_reason,'')='' AND placement_observed_at>now()-interval '24 hours')<>1 THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('camera',d.id,'unit',d.unit_key,'product',p_product,'serial',d.device_serial,'model',d.device_model,
 'connectionRevision',d.connection_revision,'host',t.host,'port',t.port,'name',d.device_name,'placement','FIELD') INTO out
 FROM public.camera_devices d JOIN public.cos_wall_targets_v1(1,p_camera) t ON t.camera_device_id=d.id AND t.unit_key=d.unit_key
 WHERE d.id=p_camera AND d.unit_key=p_unit AND d.activation_state='active' AND d.monitoring_enabled AND NOT coalesce(d.do_not_use,false)
 AND nullif(trim(d.device_serial),'') IS NOT NULL AND nullif(trim(d.device_model),'') IS NOT NULL;
 RETURN out;
END $$;
CREATE FUNCTION public.cos_holiday_native_claim_v1(p_source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r app_private.holiday_native_camera_runs_v1%ROWTYPE; n timestamptz:=clock_timestamp();
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' OR p_source NOT IN ('apply','restore') THEN RAISE EXCEPTION 'service only' USING ERRCODE='42501'; END IF;
 INSERT INTO app_private.holiday_native_worker_heartbeat_v1 VALUES(p_source,n) ON CONFLICT(source) DO UPDATE SET observed_at=excluded.observed_at;
 IF NOT pg_try_advisory_xact_lock(20261222,963) THEN RETURN NULL; END IF;
 -- Serialise the candidate worker across all cameras initially. Never claim a
 -- second camera while a previous request can still be on the wire.
 IF EXISTS(SELECT 1 FROM app_private.holiday_native_camera_runs_v1 WHERE lease_until>=n) THEN RETURN NULL; END IF;
 -- A completely missed window with no attempted device operation expires as
 -- held. An expired run with an attempted operation remains reserved for restoration.
 UPDATE app_private.holiday_native_camera_runs_v1 SET phase='held',last_result='window expired before any camera write',updated_at=n
 WHERE phase IN ('ready','applying') AND end_at<=n AND lease_until<n
 AND journal->'attempted'='[]'::jsonb AND journal->'applied'='[]'::jsonb;
 IF p_source='apply' AND NOT EXISTS(SELECT 1 FROM app_private.holiday_native_release_gate_v1 WHERE singleton AND enabled) THEN RETURN NULL; END IF;
 IF p_source='apply' AND EXISTS(SELECT 1 FROM app_private.holiday_native_camera_runs_v1 q
 WHERE q.phase IN ('applying','active','restoring') AND (q.end_at<=n OR q.journal->>'error' IS NOT NULL OR q.phase='restoring')) THEN RETURN NULL; END IF;
 SELECT * INTO r FROM app_private.holiday_native_camera_runs_v1 q
 WHERE q.lease_until<n AND (
  (p_source='apply' AND q.phase IN ('ready','applying') AND q.start_at<=n AND n<q.end_at AND q.journal->>'error' IS NULL)
  OR (p_source='restore' AND q.phase IN ('applying','active','restoring') AND (q.end_at<=n OR q.journal->>'error' IS NOT NULL OR q.phase='restoring'))
 ) ORDER BY CASE WHEN p_source='restore' THEN q.end_at ELSE q.start_at END,q.camera_id FOR UPDATE SKIP LOCKED LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE app_private.holiday_native_camera_runs_v1 SET revision=revision+1,lease_until=n+interval '180 seconds',phase=CASE WHEN p_source='restore' THEN 'restoring' ELSE 'applying' END,updated_at=n WHERE run_id=r.run_id RETURNING * INTO r;
 RETURN to_jsonb(r);
END $$;
CREATE FUNCTION public.cos_holiday_native_fence_v1(p_run uuid,p_revision bigint,p_source text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT current_setting('role',true)='service_role' AND EXISTS(
 SELECT 1 FROM app_private.holiday_native_camera_runs_v1 r WHERE r.run_id=p_run AND r.revision=p_revision AND r.lease_until>now()+interval '20 seconds'
 AND ((p_source='apply' AND r.phase='applying' AND now()>=r.start_at AND now()+interval '20 seconds'<r.end_at
 AND EXISTS(SELECT 1 FROM app_private.holiday_native_release_gate_v1 WHERE singleton AND enabled)) OR (p_source='restore' AND r.phase='restoring'))
 )
$$;
-- Separate job must actually have called the restore worker recently. Candidate
-- job names/commands below are a contract; no jobs are installed or enabled here.
CREATE FUNCTION public.cos_holiday_native_restore_ready_v1(p_run uuid,p_revision bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT current_setting('role',true)='service_role'
 AND public.cos_holiday_native_fence_v1(p_run,p_revision,'apply')
 AND EXISTS(SELECT 1 FROM app_private.holiday_native_worker_heartbeat_v1 WHERE source='restore' AND observed_at>now()-interval '3 minutes')
 AND EXISTS(SELECT 1 FROM cron.job WHERE jobname='cos-holiday-native-restore-v1' AND active AND schedule='* * * * *' AND trim(command)= 'select public.cos_holiday_native_dispatch_v1(''restore'');')
 AND EXISTS(SELECT 1 FROM cron.job WHERE jobname='cos-holiday-native-apply-v1' AND active AND schedule='* * * * *' AND trim(command)= 'select public.cos_holiday_native_dispatch_v1(''apply'');')
$$;
CREATE FUNCTION public.cos_holiday_native_save_v1(p_run uuid,p_revision bigint,p_journal jsonb,p_final text DEFAULT NULL,p_result text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service only' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_journal) IS DISTINCT FROM 'object'
 OR NOT (p_journal ? 'error')
 OR jsonb_typeof(p_journal->'error') NOT IN ('null','string')
 OR jsonb_typeof(p_journal->'attempted') IS DISTINCT FROM 'array'
 OR jsonb_typeof(p_journal->'applied') IS DISTINCT FROM 'array'
 OR jsonb_typeof(p_journal->'restored') IS DISTINCT FROM 'array'
 OR jsonb_typeof(p_journal->'restoreErrors') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['attempted','applied','restored']) k
 WHERE NOT ('["intrusionPlan","intrusionLink"]'::jsonb @> (p_journal->k))
 OR jsonb_array_length(p_journal->k)<>(SELECT count(DISTINCT j.value) FROM jsonb_array_elements(p_journal->k) j))
 OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_journal->'restoreErrors') j WHERE jsonb_typeof(j.value)<>'string')
 THEN RETURN false; END IF;
 UPDATE app_private.holiday_native_camera_runs_v1 r SET journal=p_journal,
 phase=coalesce(p_final,r.phase),last_result=left(p_result,200),checked_at=CASE WHEN p_final IN ('active','restored') THEN now() ELSE r.checked_at END,
 lease_until=CASE WHEN p_final IS NULL THEN r.lease_until ELSE now() END,updated_at=now()
 WHERE r.run_id=p_run AND r.revision=p_revision AND r.lease_until>now()
 AND r.phase IN ('applying','restoring')
 AND (p_journal->'attempted') @> (r.journal->'attempted') AND (p_journal->'applied') @> (r.journal->'applied') AND (p_journal->'restored') @> (r.journal->'restored')
 AND (p_journal->'restoreErrors') @> (r.journal->'restoreErrors')
 AND (r.journal->>'error' IS NULL OR (p_journal->>'error')=(r.journal->>'error'))
 AND (p_final IS NULL OR (r.phase='applying' AND p_final IN ('active','restoring','held')) OR (r.phase='restoring' AND p_final IN ('restored','needs_attention','restoring')))
 AND (p_final IS DISTINCT FROM 'held' OR jsonb_array_length(p_journal->'attempted')=0)
 AND (p_final IS DISTINCT FROM 'active' OR (p_journal->>'error' IS NULL AND jsonb_array_length(p_journal->'applied')=2))
 AND (p_final IS DISTINCT FROM 'restored' OR (jsonb_array_length(p_journal->'restoreErrors')=0 AND jsonb_array_length(p_journal->'restored')=2));
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n=1;
END $$;
CREATE FUNCTION public.cos_holiday_native_reserved_v1(p_unit text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT current_setting('role',true)='service_role' AND EXISTS(SELECT 1 FROM app_private.holiday_native_camera_runs_v1 WHERE unit_key=p_unit AND phase IN ('ready','applying','active','restoring','needs_attention'))
$$;
REVOKE ALL ON FUNCTION public.cos_holiday_native_exact_target_v1(text,text,bigint),public.cos_holiday_native_claim_v1(text),public.cos_holiday_native_fence_v1(uuid,bigint,text),public.cos_holiday_native_restore_ready_v1(uuid,bigint),public.cos_holiday_native_save_v1(uuid,bigint,jsonb,text,text),public.cos_holiday_native_reserved_v1(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cos_holiday_native_exact_target_v1(text,text,bigint),public.cos_holiday_native_claim_v1(text),public.cos_holiday_native_fence_v1(uuid,bigint,text),public.cos_holiday_native_restore_ready_v1(uuid,bigint),public.cos_holiday_native_save_v1(uuid,bigint,jsonb,text,text),public.cos_holiday_native_reserved_v1(text) TO service_role;
-- Enqueue with complete exact preview and explicit owner approval is deliberately
-- not exposed to the worker. The release needs the reviewed owner action.

-- Inert dispatch function; no scheduling is enabled by the migration.
CREATE FUNCTION public.cos_holiday_native_dispatch_v1(p_source text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE secret text; out_id bigint;
BEGIN
 IF current_setting('role',true) NOT IN ('service_role','postgres') AND session_user<>'postgres' THEN RAISE EXCEPTION 'server only' USING ERRCODE='42501'; END IF;
 IF p_source NOT IN ('apply','restore') THEN RAISE EXCEPTION 'bad source'; END IF;
 SELECT decrypted_secret INTO secret FROM vault.decrypted_secrets WHERE name='camera_health_cron_secret';
 IF secret IS NULL THEN RAISE EXCEPTION 'cron secret missing'; END IF;
 SELECT net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/holiday-native-worker-v1',headers:=jsonb_build_object('content-type','application/json','x-camera-cron-secret',secret),body:=jsonb_build_object('source',p_source),timeout_milliseconds:=150000) INTO out_id;
 RETURN out_id;
END $$;
REVOKE ALL ON FUNCTION public.cos_holiday_native_dispatch_v1(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cos_holiday_native_dispatch_v1(text) TO service_role;
-- Intended independent cron commands (do NOT execute yet):
-- select public.cos_holiday_native_dispatch_v1('restore');
-- select public.cos_holiday_native_dispatch_v1('apply');
-- Cooperating manual/legacy writers use the SAME unit gate before any PUT.
-- Stage insertion and external writer acquisition use the same advisory key.
CREATE TABLE app_private.holiday_native_writer_leases_v1(
 unit_key text PRIMARY KEY, token uuid NOT NULL, lease_until timestamptz NOT NULL
);
ALTER TABLE app_private.holiday_native_writer_leases_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.holiday_native_writer_leases_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION app_private.holiday_native_stage_guard_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext(NEW.unit_key),963);
 IF NEW.phase<>'ready' OR NEW.approved_at>clock_timestamp() OR NEW.approved_at<clock_timestamp()-interval '24 hours'
 OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=NEW.approved_by AND p.role='owner' AND p.active=true AND p.archived_at IS NULL)
 OR EXISTS(SELECT 1 FROM app_private.holiday_native_writer_leases_v1 WHERE unit_key=NEW.unit_key AND lease_until>now())
 THEN RAISE EXCEPTION 'exact owner approval or exclusive stage gate unavailable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER holiday_native_stage_guard_v1 BEFORE INSERT ON app_private.holiday_native_camera_runs_v1
FOR EACH ROW EXECUTE FUNCTION app_private.holiday_native_stage_guard_v1();
CREATE FUNCTION public.cos_holiday_native_writer_acquire_v1(p_unit text,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' OR p_unit IS NULL OR p_token IS NULL THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_unit),963);
 IF public.cos_holiday_native_reserved_v1(p_unit) THEN RETURN false; END IF;
 INSERT INTO app_private.holiday_native_writer_leases_v1 VALUES(p_unit,p_token,now()+interval '120 seconds')
 ON CONFLICT(unit_key) DO UPDATE SET token=excluded.token,lease_until=excluded.lease_until
 WHERE app_private.holiday_native_writer_leases_v1.lease_until<now();
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n=1;
END $$;
CREATE FUNCTION public.cos_holiday_native_writer_release_v1(p_unit text,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RETURN false; END IF;
 DELETE FROM app_private.holiday_native_writer_leases_v1 WHERE unit_key=p_unit AND token=p_token;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.cos_holiday_native_writer_acquire_v1(text,uuid),public.cos_holiday_native_writer_release_v1(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cos_holiday_native_writer_acquire_v1(text,uuid),public.cos_holiday_native_writer_release_v1(text,uuid) TO service_role;
