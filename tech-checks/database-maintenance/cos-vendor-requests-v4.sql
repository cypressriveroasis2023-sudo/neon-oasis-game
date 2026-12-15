-- Apply after vendor requests v1-v3. No inventory edits or customer data in this file.
-- An Eyeforce number belongs to a specific assignment, not to a unit forever.
-- Verified imports require one reviewed source reference for each unit and A#.
create table if not exists app_private.vendor_verified_accounts (
  unit_key text not null check (unit_key ~ '^[A-Z0-9]{2,80}$'),
  product text not null check (product ~ '^[1-9][0-9]{0,14}$'),
  customer text not null check (btrim(customer) <> ''),
  address text not null check (btrim(address) <> ''),
  eye text not null check (eye ~ '^EYE[0-9]{3,8}$'),
  evidence_ref text not null check (btrim(evidence_ref) <> ''),
  site text, verified_at timestamptz not null default now(), retired_at timestamptz,
  primary key(unit_key, product, customer, address)
);
revoke all on app_private.vendor_verified_accounts from public, anon, authenticated;
alter table app_private.vendor_unit_accounts add column if not exists assignment jsonb;
alter table app_private.vendor_requests
  add column if not exists assignment jsonb,
  add column if not exists swap_target_assignment jsonb,
  add column if not exists swap_applied_at timestamptz;

-- Keep the same authorization as v2. The Auth login can be an internal placeholder.
create or replace function public.cos_vendor_actor_v1(p_user uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('owner', coalesce(bool_or(p.role::text = 'owner' and p.active and p.archived_at is null), false),
                            'fleet', coalesce(app_private.cos_verified_fleet_actor(p_user), false),
                            'name', max(coalesce(nullif(p.full_name,''), p.username)),
                            'email', max(nullif(lower(btrim(p.notification_email)),'')) filter (where p.active and p.archived_at is null))
  from public.profiles p where p.user_id = p_user
$$;

-- Resolve the COS unit's existing A# link(s) first. A browser-supplied product is
-- only an assertion to check. Never create a binding from a label, IP or address.
create or replace function app_private.vendor_assignment_v1(p_unit text, p_product text default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  k text := app_private.vendor_unit_key_v1(p_unit);
  pid text; products int; links int;
  f app_private.cos_mhelp_field_list%rowtype;
begin
  select count(distinct product), min(product), count(*) filter (where linked)
    into products, pid, links
    from (
      select l.mhelp_product_id product, true linked from app_private.cos_mhelp_unit_link l
       where app_private.vendor_unit_key_v1(l.unit_key) = k
      union all
      select d.mhelp_product_id, false from public.camera_devices d
       where app_private.vendor_unit_key_v1(d.unit_key) = k and d.activation_state = 'active'
         and not coalesce(d.do_not_use,false) and d.mhelp_product_id is not null
    ) ids;
  if k !~ '^[A-Z0-9]{2,80}$' or products = 0 then
    return jsonb_build_object('issue','No verified mHelp A# for this unit.');
  end if;
  if products <> 1 or links > 1 or (nullif(btrim(p_product),'') is not null and btrim(p_product) <> pid)
     or exists(select 1 from app_private.cos_mhelp_unit_link l
                where l.mhelp_product_id = pid and app_private.vendor_unit_key_v1(l.unit_key) <> k)
     or exists(select 1 from public.camera_devices d
                where d.mhelp_product_id = pid and d.activation_state = 'active' and not coalesce(d.do_not_use,false)
                  and app_private.vendor_unit_key_v1(d.unit_key) <> k) then
    return jsonb_build_object('issue','The unit and mHelp A# conflict. Check the assignment.');
  end if;
  select * into f from app_private.cos_mhelp_field_list where mhelp_product_id = pid;
  if not found or f.lifecycle is distinct from 'UNFLAGGED' or f.hold_reason is not null then
    return jsonb_build_object('issue','Check this unit’s mHelp record before using an account.');
  end if;
  if f.placement is distinct from 'FIELD' or nullif(btrim(f.customer),'') is null or nullif(btrim(f.source_address),'') is null then
    return jsonb_build_object('product',pid,'manual_only',true,'issue','No current field assignment with a customer and address.');
  end if;
  return jsonb_build_object('product',pid,'customer',f.customer,'address',f.source_address);
end $$;

create or replace function public.cos_vendor_details_v1(p_unit text, p_product text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  k text := app_private.vendor_unit_key_v1(p_unit);
  binding jsonb := app_private.vendor_assignment_v1(p_unit, p_product);
  a app_private.vendor_unit_accounts%rowtype;
  v app_private.vendor_verified_accounts%rowtype;
  details jsonb; n int; candidate text;
begin
  -- There is no authoritative current job number or ICCID on the mHelp field row.
  details := jsonb_build_object('product',null,'customer',null,'address',null,'site',null,
    'job',null,'sim',null,'shared',null,'issue',null,'eye',null,'how',null,'by',null,'at',null) || binding;
  if binding ? 'issue' then return details; end if;

  select count(*) into n from app_private.cos_mhelp_field_list f
   where f.placement = 'FIELD' and f.lifecycle = 'UNFLAGGED' and f.customer = binding->>'customer'
     and f.source_address = binding->>'address';
  select * into v from app_private.vendor_verified_accounts
   where unit_key = k and product = binding->>'product' and customer = binding->>'customer'
     and address = binding->>'address' and retired_at is null;
  select * into a from app_private.vendor_unit_accounts where unit_key = k and assignment = binding;
  details := details || jsonb_build_object('shared',n,'site',nullif(btrim(v.site),''));
  candidate := coalesce(a.eye,v.eye);
  -- A camera ID alone has no site proof. Only a current, confirmed camera can
  -- contradict an assignment. Pending IDs must never populate the field.
  if (a.eye is not null and v.eye is not null and a.eye <> v.eye)
     or exists (select 1 from public.camera_devices d
                 where d.activation_state = 'active' and not coalesce(d.do_not_use,false)
                   and app_private.vendor_unit_key_v1(d.unit_key) = k
                   and d.eyeforce_link_status = 'confirmed' and nullif(btrim(d.eyeforce_id),'') is not null
                   and upper(btrim(d.eyeforce_id)) <> candidate) then
    return details || jsonb_build_object('issue','Conflicting Eyeforce numbers. Verify this assignment before sending.');
  end if;
  return details || jsonb_build_object('eye',candidate,'by',a.set_by_name,'at',coalesce(a.set_at,v.verified_at),
    'how',coalesce(a.how,case when v.eye is not null then 'verified_site' end));
end $$;

-- Preserve the small response expected by older callers, without their name-only camera fallback.
create or replace function public.cos_vendor_account_v1(p_unit text) returns jsonb
language sql stable security definer set search_path='' as $$
  select case when d->>'eye' is null then jsonb_build_object('eye',null)
    else jsonb_build_object('eye',d->>'eye','by',d->>'by','at',d->>'at','how',d->>'how') end
  from public.cos_vendor_details_v1(p_unit) d
$$;

-- Snapshot exact placement on every manual/reply/swap save. Clearing also
-- retires imported evidence so a swap/removal cannot resurrect the old number.
create or replace function public.cos_vendor_account_set_v1(p_unit text, p_eye text, p_actor uuid, p_how text default 'hand') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  k text := app_private.vendor_unit_key_v1(p_unit); e text := upper(regexp_replace(coalesce(p_eye,''), '\s', '', 'g'));
  who text := coalesce((select coalesce(nullif(full_name,''), username) from public.profiles where user_id = p_actor), 'Unknown');
  u text := left(btrim(coalesce(p_unit,'')), 120);
  binding jsonb; changed boolean; d jsonb;
begin
  if k !~ '^[A-Z0-9]{2,80}$' then raise exception 'Name the unit.'; end if;
  if p_how not in ('hand','reply','swap') then raise exception 'Unknown source.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(k, 41));
  binding := app_private.vendor_assignment_v1(p_unit);
  if e = '' then
    delete from app_private.vendor_unit_accounts where unit_key = k;
    changed := found;
    update app_private.vendor_verified_accounts set retired_at = now()
     where unit_key = k and retired_at is null;
    changed := changed or found;
  else
    if e !~ '^EYE[0-9]{3,8}$' then raise exception 'Enter EYE followed by 3 to 8 digits.'; end if;
    if binding ? 'issue' then return jsonb_build_object('eye',null,'issue',binding->>'issue'); end if;
    d := public.cos_vendor_details_v1(p_unit);
    if d->>'issue' is not null or (d->>'eye' <> e and (p_how <> 'hand' or d->>'how' = 'verified_site'))
       or exists(select 1 from app_private.vendor_verified_accounts
           where unit_key = k and product = binding->>'product' and customer = binding->>'customer'
             and address = binding->>'address' and retired_at is null and eye <> e)
       or exists(select 1 from public.camera_devices d1
           where app_private.vendor_unit_key_v1(d1.unit_key) = k and d1.activation_state = 'active'
             and not coalesce(d1.do_not_use,false) and d1.eyeforce_link_status = 'confirmed'
             and nullif(btrim(d1.eyeforce_id),'') is not null and upper(btrim(d1.eyeforce_id)) <> e) then
      return jsonb_build_object('eye',null,'issue','Conflicting Eyeforce numbers. Verify this assignment before saving.');
    end if;
    insert into app_private.vendor_unit_accounts(unit_key, unit_name, eye, how, set_by, set_by_name, assignment)
      values (k, u, e, p_how, p_actor, who, binding)
      on conflict (unit_key) do update set unit_name = excluded.unit_name, eye = excluded.eye, how = excluded.how,
        set_by = excluded.set_by, set_by_name = excluded.set_by_name, set_at = now(), assignment = excluded.assignment
      where app_private.vendor_unit_accounts.eye is distinct from excluded.eye
         or app_private.vendor_unit_accounts.assignment is distinct from excluded.assignment;
    changed := found;
  end if;
  if changed then
    insert into app_private.vendor_unit_account_log(unit_key, unit_name, eye, how, by_id, by_name)
    values (k, u, nullif(e,''), p_how, p_actor, who);
  end if;
  return public.cos_vendor_account_v1(p_unit);
end $$;

-- Retain the original claim/idempotency protocol. A late vendor reply must
-- never write to whatever site the unit happens to be at when it arrives.
create or replace function public.cos_vendor_claim_v1(p_id uuid, p_kind text, p_unit text, p_values jsonb, p_mail jsonb, p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r app_private.vendor_requests%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 31));
  select * into r from app_private.vendor_requests where id = p_id;
  if found then
    if r.kind <> p_kind or r.requested_by <> p_actor then raise exception 'This request id was already used for something else.'; end if;
    return jsonb_build_object('state', r.state, 'sent_at', r.sent_at, 'sheet', r.sheet, 'error', r.error);
  end if;
  insert into app_private.vendor_requests(id, kind, unit_name, vals, mail, requested_by, requested_by_name, assignment, swap_target_assignment)
  values (p_id, p_kind, left(p_unit, 120), p_values, p_mail, p_actor,
          coalesce((select coalesce(nullif(full_name,''), username) from public.profiles where user_id = p_actor), 'Unknown'),
          case when p_kind in ('monitor_add','monitor_remove','monitor_swap') then app_private.vendor_assignment_v1(p_unit) end,
          case when p_kind = 'monitor_swap' then app_private.vendor_assignment_v1(p_values->>'new_unit') end);
  return jsonb_build_object('state', 'new');
end $$;

create or replace function public.cos_vendor_close_v1(p_id uuid, p_actor uuid, p_note text default null, p_eye text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  r app_private.vendor_requests%rowtype; e text := upper(regexp_replace(coalesce(p_eye,''), '\s', '', 'g'));
  who text := coalesce((select coalesce(nullif(full_name,''), username) from public.profiles where user_id = p_actor), 'Unknown');
  d jsonb;
begin
  select * into r from app_private.vendor_requests where id = p_id for update;
  if not found then raise exception 'That request is not on record.'; end if;
  if r.closed_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  if e <> '' and e !~ '^EYE[0-9]{3,8}$' then raise exception 'Enter EYE followed by 3 to 8 digits.'; end if;
  if e <> '' and r.kind <> 'monitor_add' then raise exception 'Only a new account takes an account number here.'; end if;
  if r.state = 'sent' and ((r.kind = 'monitor_add' and e <> '') or r.kind = 'monitor_remove') then
    perform pg_advisory_xact_lock(hashtextextended(app_private.vendor_unit_key_v1(r.unit_name), 41));
    d := public.cos_vendor_details_v1(r.unit_name);
    if d->>'issue' is not null or r.assignment is distinct from app_private.vendor_assignment_v1(r.unit_name)
       or (r.kind = 'monitor_remove' and d->>'eye' is not null and d->>'eye' is distinct from r.vals->>'eye') then
      return jsonb_build_object('ok',false,'error','The assignment or account changed. Check the vendor reply against the current site.');
    end if;
    d := public.cos_vendor_account_set_v1(r.unit_name, e, p_actor, 'reply');
    if d->>'issue' is not null then return jsonb_build_object('ok',false,'error',d->>'issue'); end if;
  end if;
  update app_private.vendor_requests set closed_at = now(), closed_by_name = who, closed_note = nullif(left(btrim(coalesce(p_note,'')), 300), '') where id = p_id;
  return jsonb_build_object('ok', true, 'unit', r.unit_name, 'account', public.cos_vendor_account_v1(r.unit_name));
end $$;

-- Move the number only after Gmail accepted this exact swap. Check both snapshots
-- again and serialize the two writes so neither half of the transfer can stand alone.
create or replace function public.cos_vendor_swap_v1(p_id uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  r app_private.vendor_requests%rowtype;
  src text; dst text; incoming text; expected text; current_src jsonb; current_dst jsonb; saved jsonb;
begin
  select * into r from app_private.vendor_requests where id = p_id for update;
  if not found or r.requested_by is distinct from p_actor or r.kind <> 'monitor_swap' or r.state <> 'sent' then
    return jsonb_build_object('ok',false,'issue','No matching sent swap request.');
  end if;
  if r.swap_applied_at is not null then return jsonb_build_object('ok',true); end if;
  incoming := r.vals->>'new_unit';
  expected := r.vals->>'eye';
  src := app_private.vendor_unit_key_v1(r.unit_name);
  dst := app_private.vendor_unit_key_v1(incoming);
  if src = dst or coalesce(expected,'') !~ '^EYE[0-9]{3,8}$' then
    return jsonb_build_object('ok',false,'issue','Check the two units and Eyeforce number.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(least(src,dst),41));
  perform pg_advisory_xact_lock(hashtextextended(greatest(src,dst),41));
  current_src := public.cos_vendor_details_v1(r.unit_name);
  current_dst := public.cos_vendor_details_v1(incoming);
  if current_src->>'issue' is not null or current_dst->>'issue' is not null
     or r.assignment is distinct from app_private.vendor_assignment_v1(r.unit_name)
     or r.swap_target_assignment is distinct from app_private.vendor_assignment_v1(incoming)
     or r.assignment->>'customer' is distinct from r.swap_target_assignment->>'customer'
     or r.assignment->>'address' is distinct from r.swap_target_assignment->>'address'
     or coalesce(current_src->>'eye',expected) <> expected or coalesce(current_dst->>'eye',expected) <> expected then
    return jsonb_build_object('ok',false,'issue','Check both field assignments and the account before moving the number.');
  end if;
  saved := public.cos_vendor_account_set_v1(incoming, expected, p_actor, 'swap');
  if saved->>'eye' is distinct from expected then
    return jsonb_build_object('ok',false,'issue',coalesce(saved->>'issue','Check the replacement unit.'));
  end if;
  perform public.cos_vendor_account_set_v1(r.unit_name, '', p_actor, 'swap');
  update app_private.vendor_requests set swap_applied_at = now() where id = p_id;
  return jsonb_build_object('ok',true);
end $$;

revoke all on function app_private.vendor_assignment_v1(text,text) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['public.cos_vendor_actor_v1(uuid)','public.cos_vendor_details_v1(text,text)',
                           'public.cos_vendor_account_v1(text)','public.cos_vendor_account_set_v1(text,text,uuid,text)',
                           'public.cos_vendor_claim_v1(uuid,text,text,jsonb,jsonb,uuid)','public.cos_vendor_close_v1(uuid,uuid,text,text)',
                           'public.cos_vendor_swap_v1(uuid,uuid)'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated';
    execute 'grant execute on function ' || f || ' to service_role';
  end loop;
end $$;
