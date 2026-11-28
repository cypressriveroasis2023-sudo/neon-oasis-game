-- Watchful setup check: 4 camera models found on COS units that were not on the v3 catalog (Tech Check goqrnolcvqnirjmzaeyk).
-- NOT APPLIED until James says go. Rollback: watchful-setup-models-20261128-rollback.sql
--
-- Each new model gets its own published checklist, copied item for item from the closest model already on the list,
-- with every item marked UNCONFIRMED and the help text saying which model it was borrowed from. No existing row,
-- template or check is changed. Found by matching camera_devices.device_model to ws_device_models on 2026-11-28:
--   ALI-PB50-UAI-D  standalone camera  SOLARSPOTTER 010, 029 (4 cameras)  borrows ALI-PB50-LUAIS
--   ALI-FB81-LUA-D  standalone camera  SOLARSPOTTER 035                   borrows ALI-FB41-LUA-D
--   ALI-NR080F-1    recorder (8 ch)    SPOTTER 197, 198                   borrows ALI-NR040F-1
--   ALI-HR040F-1    recorder (hybrid)  SPOTTER 019, 027                   borrows ALI-NR040F-1
-- Left out on purpose (bench/test cameras on no unit): ALI-PS40-VAI, ALI-PS40-VAI-D, ALI-PT50-VUAIF.
begin;
select set_config('cos.audit_reason', 'add 4 models seen on COS units, borrowed standards (2026-11-28)', true);

create temp table ws_add(model text, role app_private.ws_device_role, unit_type text, src text,
  units int, devices int, examples text, what text) on commit drop;
insert into ws_add values
  ('ALI-PB50-UAI-D', 'camera_standalone', 'Solar Spotter (SS)',    'ALI-PB50-LUAIS', 2, 4, 'SOLARSPOTTER 010; SOLARSPOTTER 029', 'standalone camera'),
  ('ALI-FB81-LUA-D', 'camera_standalone', 'Solar Spotter (SS)',    'ALI-FB41-LUA-D', 1, 1, 'SOLARSPOTTER 035', 'standalone camera'),
  ('ALI-NR080F-1',   'nvr',               'Spotter (NVR trailer)', 'ALI-NR040F-1',   2, 2, 'SPOTTER 197; SPOTTER 198', '8-channel recorder'),
  ('ALI-HR040F-1',   'nvr',               'Spotter (NVR trailer)', 'ALI-NR040F-1',   2, 2, 'SPOTTER 019; SPOTTER 027', 'hybrid recorder');

do $$
declare a record; src_model uuid; src_tpl uuid; new_model uuid; new_tpl uuid; n int;
begin
  for a in select * from ws_add loop
    if exists (select 1 from app_private.ws_device_models where upper(model) = upper(a.model)) then
      raise exception '% is already on the list', a.model;
    end if;
    select id into src_model from app_private.ws_device_models where model = a.src and device_role = a.role and brand = 'Alibi (Uniview OEM)';
    if src_model is null then raise exception 'source model % not found', a.src; end if;
    src_tpl := app_private.ws_published_template(src_model, null, case when a.role = 'nvr' then 'nvr' else 'camera' end::app_private.ws_template_scope);
    if src_tpl is null or not exists (select 1 from app_private.ws_checklist_templates where id = src_tpl and device_model_id = src_model) then
      raise exception 'no model-specific published template for %', a.src;
    end if;

    new_model := md5('ws|model|Alibi (Uniview OEM)|' || a.model || '|' || a.role)::uuid;
    insert into app_private.ws_device_models(id, device_role, brand, model, firmware_seen, reference_standard, reference_units,
      setup_checklist, standard_status, source)
    values (new_model, a.role, 'Alibi (Uniview OEM)', a.model, null,
      'no working reference yet; borrows the ' || a.src || ' standard until James confirms',
      null, 'Same steps as ' || a.src || ' (check with James)', 'UNCONFIRMED',
      'COS camera records (camera_devices), 2026-11-28');
    insert into app_private.ws_unit_type_models(unit_type, device_model_id, position, snapshot_units, snapshot_devices_or_channels, snapshot_example_units)
    values (a.unit_type, new_model, app_private.ws_position_for(a.role), a.units, a.devices, a.examples);

    new_tpl := md5('ws|tpl|' || new_model || '|1')::uuid;
    insert into app_private.ws_checklist_templates(id, device_model_id, device_role, scope, name, version, status)
    select new_tpl, new_model, null, scope, case when a.role = 'nvr' then 'Recorder ' else 'Camera ' end || a.model, 1, 'draft'
    from app_private.ws_checklist_templates where id = src_tpl;

    insert into app_private.ws_checklist_template_items(template_id, code, title, standard, instructions, help_text, standard_status,
      repeat_per, value_type, value_options, evidence, evidence_group, required, placeholder_key, sort_order)
    select new_tpl, code, title, standard, instructions,
      'No working reference yet for the ' || a.model || ' (' || a.what || '): these steps are borrowed from the ' || a.src
        || ' and are not confirmed for this model. Check with James if anything on screen looks different.'
        || coalesce(' ' || help_text, ''),
      case when standard_status = 'PLACEHOLDER' then 'PLACEHOLDER' else 'UNCONFIRMED' end::app_private.ws_standard_status,
      repeat_per, value_type, value_options, evidence, evidence_group, required,
      replace(placeholder_key, a.src, a.model), sort_order
    from app_private.ws_checklist_template_items where template_id = src_tpl;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'template for % copied no items', a.src; end if;

    insert into app_private.ws_placeholders(key, description)
    select replace(placeholder_key, a.src, a.model),
           case when a.role = 'nvr' then 'Recorder ' else 'Camera ' end || a.model || ': ' || title
    from app_private.ws_checklist_template_items where template_id = new_tpl and placeholder_key is not null
    on conflict (key) do nothing;

    update app_private.ws_checklist_templates set status = 'published', published_at = now(),
      change_note = 'v1: borrowed from ' || a.src || ' (2026-11-28), not confirmed for this model'
    where id = new_tpl;
  end loop;
end $$;

-- proof inside the change: every new model is on its unit type's pick list with a published checklist of its own
do $$
declare bad text;
begin
  select string_agg(a.model, ', ') into bad from ws_add a
  where not exists (select 1 from app_private.ws_pick_list p where p.model = a.model and p.unit_type = a.unit_type)
     or not exists (select 1 from app_private.ws_checklist_templates t join app_private.ws_device_models m on m.id = t.device_model_id
                    where m.model = a.model and t.status = 'published');
  if bad is not null then raise exception 'not ready: %', bad; end if;
end $$;
commit;
