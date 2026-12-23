-- Verified vendor inventory restores three missing model labels only.
-- Rollback criteria in 20261215_firmware.md.
update public.camera_devices d set device_model=d.source_metadata->>'deviceModel'
where d.unit_key='HELIOS 010' and d.id in (3304,3305,3306) and d.device_model is null
  and d.device_type='IPC' and d.activation_state='active' and d.do_not_use is not true
  and d.source_metadata->>'identityStatus'='verified' and d.source_metadata->>'matchedBy'='device_serial'
  and d.source_metadata->>'resourceSerial'=d.device_serial
  and d.source_metadata->>'deviceModel'=case when id=3306 then 'ALI-PZ40-UZAI-D' else 'ALI-PB50-LUAIS-D' end
  and not exists(select 1 from public.camera_devices x where x.device_serial=d.device_serial and x.id<>d.id and x.activation_state='active');
