-- Operations (tughscoxralhofrckvxy). Read-only, called only by cos-alert-recipients.
-- The authenticated Alerts service supplies exact mHelp product IDs. A missed
-- match must never fall back to a similarly named unit or customer.
create or replace function public.cos_alert_recipients_v1(p_ids text[])
returns jsonb
language sql stable security definer
set search_path = ''
as $fn$
with source as (
  select b.records
  from cos_mhelp_placement_private.live_inventory_control c
  join cos_mhelp_placement_private.upload_batches b on b.source_sha256 = c.active_source_sha256
  where c.singleton and c.enabled
    and c.last_success_at between now() - interval '45 minutes' and now()
    and jsonb_typeof(b.records) = 'array'
    and cardinality(p_ids) between 0 and 100
    and not exists (
      select 1 from unnest(p_ids) x where x is null or x !~ '^[1-9][0-9]{0,14}$'
    )
), placement as (
  -- Match the board's latest manual Shop exclusion, including a later clear.
  select distinct on (upper(btrim(e.unit_key)))
    regexp_replace(upper(btrim(e.unit_key)), '[^A-Z0-9]', '', 'g') as unit_key, e.action, e.value
  from cos_fleet_hand_edit_private.unit_status_edit_log e
  where e.field = 'placement'
  order by upper(btrim(e.unit_key)), e.seq desc
), selected as (
  select x, count(*) over (partition by x->>'productId') as matches
  from source s cross join lateral jsonb_array_elements(s.records) x
  where x->>'productId' = any(p_ids)
), verified as (
  select x->>'productId' as id, x->>'unitNumber' as label, x->>'customerId' as customer_id,
         x->>'customer' as customer, x->'sourceAddress' as addr
  from selected
  where matches = 1 and x->>'placement' = 'FIELD' and x->>'lifecycle' = 'UNFLAGGED'
    and nullif(btrim(x->>'holdReason'), '') is null
    and nullif(btrim(x->>'customerId'), '') is not null
    and nullif(btrim(x->>'customer'), '') is not null
    and nullif(btrim(x->>'unitNumber'), '') is not null
    and not exists (
      select 1 from placement p
      where p.action = 'set' and p.value = 'SHOP'
        and p.unit_key = regexp_replace(upper(x->>'unitNumber'), '[^A-Z0-9]', '', 'g')
    )
), items as (
  select v.id, jsonb_build_object(
    'productId', v.id, 'label', v.label, 'customerId', v.customer_id, 'customer', v.customer,
    'street', coalesce(v.addr->>'street', ''), 'city', coalesce(v.addr->>'city', ''),
    'zip', coalesce(v.addr->>'zip', ''),
    -- Tech Check adds the designated AT&T contact. Never return shared addresses.
    'emails', case when v.customer ~* '^\s*AT\s*&\s*T\M' then '[]'::jsonb else (
      select coalesce(jsonb_agg(distinct lower(e.email) order by lower(e.email)), '[]'::jsonb)
      from public.customers c
      join public.customer_contacts cc on cc.customer_id = c.id and coalesce(cc.is_primary, true)
      cross join lateral regexp_split_to_table(cc.email, '[,;\s]+') p(token)
      cross join lateral (select btrim(p.token, '<>') as email) e
      where c.customer_number = 'MHD-' || v.customer_id
        and c.name !~* '^\s*AT\s*&\s*T\M'
        and e.email ~ '^[A-Za-z0-9._%+''-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'
    ) end,
    'openTicket', exists (
      select 1 from cos_mhelp_placement_private.census_mhelp_ticket t
      where t.equipment_id = v.id and t.created_at > now() - interval '120 days'
        and lower(btrim(t.status_label)) in ('new', 'open')
        and coalesce(t.type_label, '') !~* 'complete'
    )
  ) as item
  from verified v
)
select jsonb_build_object(
  'fresh', exists (select 1 from source),
  'items', coalesce((select jsonb_agg(item order by id) from items), '[]'::jsonb)
)
$fn$;
revoke all on function public.cos_alert_recipients_v1(text[]) from public, anon, authenticated;
grant execute on function public.cos_alert_recipients_v1(text[]) to service_role;
-- Rollback: disable cos-alert-recipients and revoke execute on public.cos_alert_recipients_v1(text[]) from service_role.
