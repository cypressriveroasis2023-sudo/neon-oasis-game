-- CANDIDATE ONLY. Apply after the reviewed native worker migration.
-- Inert by default: neither a preview nor an approval schedules a camera
-- operation until the independently tested release gate is enabled.
CREATE TABLE app_private.holiday_native_release_gate_v1(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO app_private.holiday_native_release_gate_v1 VALUES(true,false);
ALTER TABLE app_private.holiday_native_release_gate_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.holiday_native_release_gate_v1 FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE app_private.holiday_native_previews_v1(
 preview_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL, holiday_label text NOT NULL, unit_key text NOT NULL,
 product_id text NOT NULL,camera_id bigint NOT NULL,site_label text NOT NULL,
 connection_revision bigint NOT NULL,approval jsonb NOT NULL,prepared jsonb NOT NULL,
 observed_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,
 digest text NOT NULL, consumed_at timestamptz
);
ALTER TABLE app_private.holiday_native_previews_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.holiday_native_previews_v1 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION app_private.holiday_native_owner_v1(p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=p_owner AND role='owner' AND active AND archived_at IS NULL)
$$;
REVOKE ALL ON FUNCTION app_private.holiday_native_owner_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Validate source records again at approval and apply. Exact saved event ID and
-- fresh live observation are additionally verified by the read-only Edge preflight.
CREATE FUNCTION app_private.holiday_native_source_v1(p_label text,p_unit text,p_site text,p_approval jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_label='christmas_newyear_2026' AND
 (SELECT count(*) FROM public.holiday_schedule_choices WHERE holiday_label=p_label AND unit_key=p_unit)=1
 AND EXISTS(SELECT 1 FROM public.holiday_schedule_choices WHERE holiday_label=p_label AND unit_key=p_unit AND site_label=p_site
 AND id::text=p_approval->>'sourceChoiceId' AND approved_at=(p_approval->>'sourceApprovedAt')::timestamptz AND responded_at IS NOT NULL
 AND choice=p_approval->>'sourceChoice' AND approved_at IS NOT NULL AND choice IN ('closed_christmas','closed_both_holidays','closed_whole_break'))
 AND (SELECT count(DISTINCT site_label) FROM public.holiday_site_units WHERE holiday_label=p_label AND unit_key=p_unit AND coalesce(send_status,'')<>'removed')=1
 AND EXISTS(SELECT 1 FROM public.holiday_site_units WHERE holiday_label=p_label AND unit_key=p_unit AND site_label=p_site AND coalesce(send_status,'')<>'removed')
 AND (SELECT count(*) FROM public.holiday_watchful_sites WHERE holiday_label=p_label AND site_label=p_site)=1
 AND EXISTS(SELECT 1 FROM public.holiday_watchful_sites WHERE holiday_label=p_label AND site_label=p_site AND confirmed
 AND watchful_project_id=p_approval->>'project' AND watchful_timezone=p_approval->>'zone')
 AND EXISTS(SELECT 1 FROM (SELECT * FROM public.holiday_watchful_events
 WHERE holiday_label=p_label AND site_label=p_site AND event_name=p_approval->>'eventName' AND live
 ORDER BY observed_at DESC,id DESC LIMIT 1) e WHERE e.action IN ('added','kept')
 AND e.watchful_event_id=p_approval->>'eventId' AND e.watchful_project_id=p_approval->>'project'
 AND e.start_local::timestamp=(p_approval->>'startLocal')::timestamp AND e.end_local::timestamp=(p_approval->>'endLocal')::timestamp)
$$;
REVOKE ALL ON FUNCTION app_private.holiday_native_source_v1(text,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Only the authenticated server preview adapter can submit the raw baseline.
-- The owner UI receives a digest and exact scope, never sends its own baseline.
CREATE FUNCTION public.cos_holiday_native_preview_save_v1(p_owner uuid,p_label text,p_unit text,p_product text,p_camera bigint,
 p_site text,p_revision bigint,p_approval jsonb,p_prepared jsonb,p_observed timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r app_private.holiday_native_previews_v1%ROWTYPE; t jsonb; fingerprint text; n timestamptz:=clock_timestamp();
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' OR NOT app_private.holiday_native_owner_v1(p_owner)
 THEN RAISE EXCEPTION 'owner preview service only' USING ERRCODE='42501'; END IF;
 IF p_observed IS NULL OR p_observed>n OR p_observed<n-interval '5 minutes' OR
 app_private.holiday_native_source_v1(p_label,p_unit,p_site,p_approval) IS DISTINCT FROM true THEN RAISE EXCEPTION 'current approved source or observation unavailable'; END IF;
 t:=public.cos_holiday_native_exact_target_v1(p_unit,p_product,p_camera);
 IF t IS NULL OR (t->>'connectionRevision')::bigint IS DISTINCT FROM p_revision
 OR p_prepared->'identity' IS DISTINCT FROM jsonb_build_object('camera',p_camera,'product',p_product,'unit',p_unit,'serial',trim(t->>'serial'),'model',trim(t->>'model'),'port',(t->>'port')::int)
 OR jsonb_typeof(p_prepared->'baseline') IS DISTINCT FROM 'object' OR NOT (p_prepared->'baseline' ?& ARRAY['intrusionPlan','intrusionLink'])
 OR jsonb_typeof(p_prepared->'target') IS DISTINCT FROM 'object' OR NOT (p_prepared->'target' ?& ARRAY['intrusionPlan','intrusionLink'])
 OR p_prepared->'legacy' IS NULL OR p_prepared->'normal' IS NULL OR p_prepared->'holiday' IS NULL
 OR (p_prepared #>> '{window,start}') IS NULL OR (p_prepared #>> '{window,end}') IS NULL
 OR (p_prepared #>> '{window,start}')::numeric>= (p_prepared #>> '{window,end}')::numeric
 OR (p_prepared #>> '{window,start}')::numeric IS DISTINCT FROM extract(epoch FROM ((p_approval->>'startLocal')::timestamp AT TIME ZONE (p_approval->>'zone')))*1000
 OR (p_prepared #>> '{window,end}')::numeric IS DISTINCT FROM extract(epoch FROM ((p_approval->>'endLocal')::timestamp AT TIME ZONE (p_approval->>'zone')))*1000
 OR to_timestamp((p_prepared #>> '{window,start}')::numeric/1000)<=n
 OR p_prepared #>> '{window,project}' IS DISTINCT FROM p_approval->>'project'
 OR p_prepared #>> '{window,eventId}' IS DISTINCT FROM p_approval->>'eventId'
 OR p_prepared #>> '{window,zone}' IS DISTINCT FROM p_approval->>'zone'
 THEN RAISE EXCEPTION 'exact camera or immutable baseline unavailable'; END IF;
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('owner',p_owner,'holiday',p_label,'unit',p_unit,'product',p_product,'camera',p_camera,'site',p_site,'revision',p_revision,'approval',p_approval,'prepared',p_prepared,'observed',p_observed)::text,'UTF8')),'hex');
 INSERT INTO app_private.holiday_native_previews_v1(owner_id,holiday_label,unit_key,product_id,camera_id,site_label,connection_revision,approval,prepared,observed_at,expires_at,digest)
 VALUES(p_owner,p_label,p_unit,p_product,p_camera,p_site,p_revision,p_approval,p_prepared,p_observed,n+interval '15 minutes',fingerprint) RETURNING * INTO r;
 RETURN jsonb_build_object('preview_id',r.preview_id,'digest',r.digest,'unit',p_unit,'product',p_product,'camera',p_camera,'site',p_site,'expires_at',r.expires_at,'window',p_prepared->'window','normal',p_prepared->'normal','holiday',p_prepared->'holiday','warnings',p_prepared->'warnings','status','preview_only');
END $$;
REVOKE ALL ON FUNCTION public.cos_holiday_native_preview_save_v1(uuid,text,text,text,bigint,text,bigint,jsonb,jsonb,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cos_holiday_native_preview_save_v1(uuid,text,text,text,bigint,text,bigint,jsonb,jsonb,timestamptz) TO service_role;

-- Accept the explicit owner's selected receipt IDs + digests only. A whole site
-- unit is queued atomically; no partial queue when one monitoring camera is held.
-- The service adapter must authenticate the caller and use that caller's UUID.
CREATE FUNCTION public.cos_holiday_native_preview_approve_v1(p_owner uuid,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE first_row app_private.holiday_native_previews_v1%ROWTYPE; r app_private.holiday_native_previews_v1%ROWTYPE;
 item jsonb; n timestamptz:=clock_timestamp(); ids bigint[]:='{}'; receipt_ids uuid[]:='{}'; run_ids uuid[]:='{}'; out_id uuid; t jsonb;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' OR NOT app_private.holiday_native_owner_v1(p_owner)
 THEN RAISE EXCEPTION 'owner approval service only' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM app_private.holiday_native_release_gate_v1 WHERE singleton AND enabled)
 THEN RAISE EXCEPTION 'holiday release is not enabled'; END IF;
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 16 THEN RAISE EXCEPTION 'exact receipt list required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM app_private.holiday_native_worker_heartbeat_v1 WHERE source='restore' AND observed_at>n-interval '3 minutes')
 OR NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='cos-holiday-native-restore-v1' AND active AND schedule='* * * * *' AND trim(command)='select public.cos_holiday_native_dispatch_v1(''restore'');')
 OR NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='cos-holiday-native-apply-v1' AND active AND schedule='* * * * *' AND trim(command)='select public.cos_holiday_native_dispatch_v1(''apply'');')
 THEN RAISE EXCEPTION 'independent worker restoration not armed'; END IF;
 -- Sort locks by UUID to prevent overlapping approvals taking locks in opposite order.
 FOR item IN SELECT value FROM jsonb_array_elements(p_items) ORDER BY value->>'preview_id' LOOP
   IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT (item ?& ARRAY['preview_id','digest']) THEN RAISE EXCEPTION 'invalid receipt'; END IF;
   SELECT * INTO r FROM app_private.holiday_native_previews_v1 WHERE preview_id=(item->>'preview_id')::uuid FOR UPDATE;
   IF NOT FOUND OR r.owner_id<>p_owner OR r.digest IS DISTINCT FROM item->>'digest' OR r.consumed_at IS NOT NULL OR r.expires_at<=n OR
   to_timestamp((r.prepared #>> '{window,start}')::numeric/1000)<=n THEN RAISE EXCEPTION 'receipt missing, stale, changed or already consumed'; END IF;
   IF r.preview_id=ANY(receipt_ids) OR r.camera_id=ANY(ids) THEN RAISE EXCEPTION 'duplicate receipt or camera'; END IF;
   IF cardinality(ids)=0 THEN
     first_row:=r; PERFORM pg_advisory_xact_lock(hashtext(r.unit_key),963);
   ELSIF r.unit_key<>first_row.unit_key OR r.product_id<>first_row.product_id OR r.holiday_label<>first_row.holiday_label
   OR r.site_label<>first_row.site_label OR r.approval<>first_row.approval OR r.prepared->'window' IS DISTINCT FROM first_row.prepared->'window'
   THEN RAISE EXCEPTION 'mixed holiday windows or units'; END IF;
   t:=public.cos_holiday_native_exact_target_v1(r.unit_key,r.product_id,r.camera_id);
   IF t IS NULL OR (t->>'connectionRevision')::bigint IS DISTINCT FROM r.connection_revision
   OR r.prepared->'identity' IS DISTINCT FROM jsonb_build_object('camera',r.camera_id,'product',r.product_id,'unit',r.unit_key,'serial',trim(t->>'serial'),'model',trim(t->>'model'),'port',(t->>'port')::int)
   OR app_private.holiday_native_source_v1(r.holiday_label,r.unit_key,r.site_label,r.approval) IS DISTINCT FROM true THEN RAISE EXCEPTION 'source or exact camera identity changed; preview again'; END IF;
   ids:=array_append(ids,r.camera_id); receipt_ids:=array_append(receipt_ids,r.preview_id);
 END LOOP;
 IF (SELECT count(*) FROM public.camera_devices WHERE unit_key=first_row.unit_key AND activation_state='active' AND monitoring_enabled AND NOT coalesce(do_not_use,false))<>cardinality(ids)
 OR EXISTS(SELECT 1 FROM public.camera_devices WHERE unit_key=first_row.unit_key AND activation_state='active' AND monitoring_enabled AND NOT coalesce(do_not_use,false) AND NOT(id=ANY(ids)))
 THEN RAISE EXCEPTION 'all current monitoring cameras require exact verified receipts'; END IF;
 FOR r IN SELECT * FROM app_private.holiday_native_previews_v1 WHERE preview_id=ANY(receipt_ids) ORDER BY camera_id LOOP
   INSERT INTO app_private.holiday_native_camera_runs_v1(holiday_label,unit_key,product_id,camera_id,site_label,connection_revision,start_at,end_at,approval,prepared,approved_by,approved_at)
   VALUES(r.holiday_label,r.unit_key,r.product_id,r.camera_id,r.site_label,r.connection_revision,to_timestamp((r.prepared #>> '{window,start}')::numeric/1000),
   to_timestamp((r.prepared #>> '{window,end}')::numeric/1000),r.approval,r.prepared,p_owner,n) RETURNING run_id INTO out_id;
   run_ids:=array_append(run_ids,out_id);
   UPDATE app_private.holiday_native_previews_v1 SET consumed_at=n WHERE preview_id=r.preview_id;
 END LOOP;
 RETURN jsonb_build_object('status','queued_not_applied','unit',first_row.unit_key,'product',first_row.product_id,'camera_ids',ids,'run_ids',run_ids,'window',first_row.prepared->'window','approved_at',n);
END $$;
REVOKE ALL ON FUNCTION public.cos_holiday_native_preview_approve_v1(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cos_holiday_native_preview_approve_v1(uuid,jsonb) TO service_role;

-- Candidate owner display: derive the exact whole-unit set and return only
-- operator-safe metadata. Do not expose a raw baseline, target host, serial,
-- credentials, or another owner's private preview receipts. No device access.
CREATE FUNCTION public.cos_holiday_native_operator_scope_v1(p_owner uuid,p_unit text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE ids text[]; product text; site text; sites text[]; scope_hold text; cameras jsonb; runs jsonb; gate_on boolean; arming boolean;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' OR NOT app_private.holiday_native_owner_v1(p_owner)
 THEN RAISE EXCEPTION 'owner scope service only' USING ERRCODE='42501'; END IF;
 IF p_unit IS NULL OR length(p_unit) NOT BETWEEN 1 AND 100 OR upper(trim(p_unit))<>p_unit THEN RAISE EXCEPTION 'exact unit required'; END IF;
 SELECT array_agg(DISTINCT site_label ORDER BY site_label) INTO sites
 FROM public.holiday_site_units WHERE holiday_label='christmas_newyear_2026' AND unit_key=p_unit AND coalesce(send_status,'')<>'removed';
 IF coalesce(cardinality(sites),0)=0 AND NOT EXISTS(SELECT 1 FROM app_private.holiday_native_camera_runs_v1 WHERE holiday_label='christmas_newyear_2026' AND unit_key=p_unit)
 THEN RAISE EXCEPTION 'unit is not in this holiday campaign'; END IF;
 IF cardinality(sites)=1 THEN site:=sites[1]; ELSE scope_hold:='Current holiday site is missing or ambiguous'; END IF;
 IF site IS NOT NULL AND ((SELECT count(*) FROM public.holiday_schedule_choices WHERE holiday_label='christmas_newyear_2026' AND unit_key=p_unit)<>1 OR NOT EXISTS(
 SELECT 1 FROM public.holiday_schedule_choices WHERE holiday_label='christmas_newyear_2026' AND unit_key=p_unit AND site_label=site AND approved_at IS NOT NULL AND responded_at IS NOT NULL
 AND choice IN ('closed_christmas','closed_both_holidays','closed_whole_break')))
 THEN scope_hold:='No exact approved closed customer choice'; END IF;
 SELECT array_agg(DISTINCT pid) INTO ids FROM (
 SELECT mhelp_product_id pid FROM app_private.cos_mhelp_unit_link WHERE upper(trim(unit_key))=p_unit
 UNION SELECT mhelp_product_id FROM public.camera_devices WHERE unit_key=p_unit AND activation_state='active' AND monitoring_enabled AND NOT coalesce(do_not_use,false)
 ) x WHERE nullif(pid,'') IS NOT NULL;
 IF cardinality(ids)=1 AND ids[1] ~ '^[0-9]+$' THEN product:=ids[1]; ELSE scope_hold:=coalesce(scope_hold,'Current mHelp product identity is missing or ambiguous'); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('camera',d.id,'name',d.device_name,'model',d.device_model,
 'eligible',product IS NOT NULL AND public.cos_holiday_native_exact_target_v1(p_unit,product,d.id) IS NOT NULL) ORDER BY d.id),'[]'::jsonb) INTO cameras
 FROM public.camera_devices d WHERE d.unit_key=p_unit AND d.activation_state='active' AND d.monitoring_enabled AND NOT coalesce(d.do_not_use,false);
 IF jsonb_array_length(cameras) NOT BETWEEN 1 AND 16 THEN scope_hold:=coalesce(scope_hold,'Whole-unit monitoring camera count is missing or outside supported bounds');
 ELSIF EXISTS(SELECT 1 FROM jsonb_array_elements(cameras) c WHERE c->>'eligible' IS DISTINCT FROM 'true')
 THEN scope_hold:=coalesce(scope_hold,'One or more current monitoring cameras cannot be verified against the exact Field product'); END IF;
 SELECT EXISTS(SELECT 1 FROM app_private.holiday_native_release_gate_v1 WHERE singleton AND enabled) INTO gate_on;
 SELECT gate_on AND EXISTS(SELECT 1 FROM app_private.holiday_native_worker_heartbeat_v1 WHERE source='restore' AND observed_at>now()-interval '3 minutes')
 AND EXISTS(SELECT 1 FROM cron.job WHERE jobname='cos-holiday-native-restore-v1' AND active AND schedule='* * * * *' AND trim(command)='select public.cos_holiday_native_dispatch_v1(''restore'');')
 AND EXISTS(SELECT 1 FROM cron.job WHERE jobname='cos-holiday-native-apply-v1' AND active AND schedule='* * * * *' AND trim(command)='select public.cos_holiday_native_dispatch_v1(''apply'');')
 INTO arming;
 -- The journal and checked_at come from the persisted worker, not the UI.
 -- Preserve historical errors even if restoration subsequently succeeded.
 SELECT coalesce(jsonb_agg(jsonb_build_object('run_id',r.run_id,'camera',r.camera_id,'product',r.product_id,'site',r.site_label,'phase',r.phase,
 'window',r.prepared->'window','approved_at',r.approved_at,'checked_at',r.checked_at,'updated_at',r.updated_at,
 'current_binding',coalesce((t.target->>'connectionRevision')::bigint=r.connection_revision AND r.prepared->'identity'=
 jsonb_build_object('camera',r.camera_id,'product',r.product_id,'unit',r.unit_key,'serial',trim(t.target->>'serial'),'model',trim(t.target->>'model'),'port',(t.target->>'port')::int),false),
 'attempted',r.journal->'attempted','applied',r.journal->'applied','restored',r.journal->'restored',
 'apply_error',r.journal->>'error' IS NOT NULL,'restore_error_count',jsonb_array_length(r.journal->'restoreErrors'),
 'last_result',CASE WHEN r.last_result IN ('active','restored','held','needs_attention') THEN r.last_result ELSE NULL END) ORDER BY r.start_at DESC,r.camera_id),'[]'::jsonb) INTO runs
 FROM app_private.holiday_native_camera_runs_v1 r
 CROSS JOIN LATERAL (SELECT public.cos_holiday_native_exact_target_v1(r.unit_key,r.product_id,r.camera_id) AS target) t
 WHERE r.holiday_label='christmas_newyear_2026' AND r.unit_key=p_unit;
 RETURN jsonb_build_object('unit',p_unit,'product',product,'site',site,'hold_reason',scope_hold,'cameras',cameras,'runs',runs,
 'release_enabled',gate_on,'restore_ready',arming,'observed_at',clock_timestamp());
END $$;
REVOKE ALL ON FUNCTION public.cos_holiday_native_operator_scope_v1(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cos_holiday_native_operator_scope_v1(uuid,text) TO service_role;
