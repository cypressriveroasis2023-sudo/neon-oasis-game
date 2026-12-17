-- A single native snapshot, returning only fields used for handoff eligibility.
with head as materialized (select public.cos_mhelp_inventory_baseline() b),
rows as (
 select r->>'productId' id, r->>'placement' placement, r->>'lifecycle' lifecycle,
 (nullif(r->>'holdReason','') is not null or coalesce(r->'placementHeld','false')<>'false'
 or (r#>'{apiAssignment,active}' is not null and r#>'{apiAssignment,active}'<>'true')
 or (jsonb_typeof(r->'binding') is not distinct from 'object' and
 (r#>'{binding,guardCurrent}' is distinct from 'true' or r#>>'{binding,productId}' is distinct from r->>'productId'))
 or nullif(r->>'inventoryOnlyReason','') is not null or coalesce(r->'possibleAliasUnitIds','[]')<>'[]'
 or (r#>>'{binding,nativeUnitId}' is not null and count(*) over(partition by r#>>'{binding,nativeUnitId}')>1)) held,
 jsonb_typeof(r->'productId')='string' string_id
 from head cross join lateral jsonb_array_elements(b->'records') r
)
select jsonb_build_object('contract',b->'contract','origin',b->'origin','complete',b->'complete','reviewed',b->'reviewed',
 'sourceSha256',b->'sourceSha256','recordCount',b->'recordCount','apiSync',jsonb_build_object('enabled',b#>'{apiSync,enabled}','lastSuccessAt',b#>'{apiSync,lastSuccessAt}'),
 'projectionDigest',(select encode(sha256(convert_to(jsonb_agg(jsonb_build_object('product_id',id,'placement',placement,'lifecycle',lifecycle,'source_hold',held) order by id)::text,'UTF8')),'hex') from rows),
 'records',(select jsonb_agg(jsonb_build_object('productId',case when string_id then id end,'placement',placement,'lifecycle',lifecycle,'placementHeld',held) order by id) from rows)) as baseline
from head;
