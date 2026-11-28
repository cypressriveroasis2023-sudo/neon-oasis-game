-- Rollback of watchful-setup-models-20261128.sql. Published templates cannot be deleted (by design), so the 4 models
-- are switched off instead: they leave every pick list, their checklists are retired, their placeholders go.
-- A check already started on one of them keeps the items it was given.
begin;
select set_config('cos.audit_reason', 'rollback: 4 models of 2026-11-28', true);
with m as (select id from app_private.ws_device_models
           where brand = 'Alibi (Uniview OEM)' and model in ('ALI-PB50-UAI-D','ALI-FB81-LUA-D','ALI-NR080F-1','ALI-HR040F-1'))
update app_private.ws_checklist_templates set status = 'retired' where device_model_id in (select id from m) and status = 'published';
delete from app_private.ws_unit_type_models where device_model_id in (select id from app_private.ws_device_models
  where brand = 'Alibi (Uniview OEM)' and model in ('ALI-PB50-UAI-D','ALI-FB81-LUA-D','ALI-NR080F-1','ALI-HR040F-1'));
update app_private.ws_device_models set is_active = false, updated_at = now()
  where brand = 'Alibi (Uniview OEM)' and model in ('ALI-PB50-UAI-D','ALI-FB81-LUA-D','ALI-NR080F-1','ALI-HR040F-1');
delete from app_private.ws_placeholders where filled_value is null and (key like '%ALI-PB50-UAI-D%' or key like '%ALI-FB81-LUA-D%'
  or key like '%ALI-NR080F-1%' or key like '%ALI-HR040F-1%');
commit;
