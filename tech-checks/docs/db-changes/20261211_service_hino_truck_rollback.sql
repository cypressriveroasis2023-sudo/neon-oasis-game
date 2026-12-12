-- Rollback for database-maintenance/service-hino-truck-v1.sql. Puts each reader back word for word, then removes
-- the Hino truck pieces. Run only after the app no longer calls submit_morning_check_v3 (Hino rows stay in
-- morning_checks until the columns are dropped; a Hino day then reads as truck not passed).
begin;
do $$
declare
  f record; d text; n int;
begin
  for f in select * from (values
    ('public.service_departure_readiness_v1(uuid)', 'a36f7b17dd7bb4f7c98d5784174eadf5',
     E'      and jsonb_typeof(mc.truck_checks)=''object''\n      and (select count(*) from jsonb_each(mc.truck_checks))=8\n      and not exists(select 1 from jsonb_each(mc.truck_checks) x where x.value<>''true''::jsonb)\n',
     E'      and public.morning_check_vehicle_ok_v1(mc.truck_checks, mc.taking_hino, mc.hino_checks)\n'),
    ('public.owner_tech_command_board_v1(date)', 'f45c8905582af1475c647be66e636968',
     E'      v_truck_ok :=\n        jsonb_typeof(v_inspection.truck_checks)=''object''\n        and (select count(*) from jsonb_each(v_inspection.truck_checks))=8\n        and not exists(select 1 from jsonb_each(v_inspection.truck_checks) x where x.value<>''true''::jsonb);\n',
     E'      v_truck_ok := public.morning_check_vehicle_ok_v1(v_inspection.truck_checks, v_inspection.taking_hino, v_inspection.hino_checks);\n'),
    ('public.owner_tech_command_board_v1(date)', null,
     E'        ''truck_complete'',coalesce(v_truck_ok,false),\n',
     E'        ''truck_complete'',coalesce(v_truck_ok,false),\n        ''taking_hino'',coalesce(v_inspection.taking_hino,false),\n'),
    ('app_private.complete_service_daily_report_v4(uuid,jsonb,jsonb,jsonb,jsonb,jsonb)', 'd09442f9cfea55380b82a5d792d950d9',
     E'(select count(*) from jsonb_each(v_mc.truck_checks))<>8 or exists(select 1 from jsonb_each(v_mc.truck_checks) where value<>''true''::jsonb)',
     E'not public.morning_check_vehicle_ok_v1(v_mc.truck_checks, v_mc.taking_hino, v_mc.hino_checks)')
  ) as t(sig, md, new, old) loop
    d := pg_get_functiondef(f.sig::regprocedure);
    n := (length(d) - length(replace(d, f.old, ''))) / length(f.old);
    if n <> 1 then raise exception '% anchor found % times', f.sig, n; end if;
    execute replace(d, f.old, f.new);
  end loop;
end $$;
drop function public.submit_morning_check_v3(boolean,jsonb,boolean,jsonb,text[],boolean,jsonb);
drop function public.morning_check_vehicle_ok_v1(jsonb,boolean,jsonb);
alter table public.morning_checks drop column hino_checks, drop column taking_hino;
commit;
