-- Agent bridge. Available to the connected owner workspace's SQL tool, never through the web API.
-- No SQL generation, endpoint selection, sending, or approval action is delegated to model output.
-- Rollback: pause the task and drop function app_private.investigator(text,uuid,int,jsonb).
create function app_private.investigator(op text, job uuid default null, rev int default null, payload jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 j public.cos_investigations; w jsonb; rec jsonb; x jsonb; rows jsonb; a bigint; b bigint;
 reviewed int; available int; picked text; cap text; cam jsonb;
begin
 if op='queue' then
   select coalesce(jsonb_agg(to_jsonb(t) order by t.updated_at),'[]') into rows from
   (select id,revision,phase,updated_at from public.cos_investigations where
    status in ('queued','running') and phase in ('intake','review') and app_private.investigation_owner(owner_id)
    order by updated_at limit 8) t;
   return rows;
 end if;
 select * into j from public.cos_investigations where id=job and revision=rev and app_private.investigation_owner(owner_id)
   and status in ('queued','running') and phase in ('intake','review') for update;
 if not found then return '{"stale":true}'; end if;
 w:=j.work;
 if op='read' then
   return jsonb_build_object('id',job,'revision',rev,'phase',j.phase,'created',j.created_at,'email',j.email,'notes',j.notes,
    'context',w-'tasks'-'pending'-'evidence'-'timeline','timeline',jsonb_array_length(coalesce(w->'timeline','[]')),
    'entries',jsonb_array_length(coalesce(w->'evidence','[]')));
 elsif op='question' and length(trim(payload->>'question')) between 1 and 1800 then
   update public.cos_investigations set status='needs_input',phase='done',stage='More information needed',
     question=trim(payload->>'question') where id=job;
 elsif op='plan' and j.phase='intake' then
   a:=floor(extract(epoch from (payload->>'start')::timestamptz));
   b:=floor(extract(epoch from (payload->>'end')::timestamptz));
   if not coalesce(a>1700000000 and b>a and b-a<=86400 and b<=extract(epoch from now())
     and length(trim(payload->>'site')) between 4 and 180 and length(trim(payload->>'focus')) between 2 and 600
     and length(trim(payload->>'title')) between 3 and 110
     and (payload->>'start')~'(Z|[+-][0-9]{2}:[0-9]{2})$' and (payload->>'end')~'(Z|[+-][0-9]{2}:[0-9]{2})$',false)
     then raise exception 'Provide a verified site and focus, title, and past window up to 24 hours with UTC offsets'; end if;
   w:=jsonb_build_object('site',trim(payload->>'site'),'unit',nullif(trim(payload->>'unit'),''),
    'focus',trim(payload->>'focus'),'begin',a,'end',b,'timeline','[]'::jsonb,'evidence','[]'::jsonb,'gaps','[]'::jsonb);
   update public.cos_investigations set phase='sources',status='running',progress=10,title=trim(payload->>'title'),
     stage='Verifying assignments and monitoring records',work=w where id=job;
 elsif j.phase<>'review' then raise exception 'Review not available';
 elsif op in ('timeline','evidence') then
   select coalesce(jsonb_agg(case when op='timeline' then v else (v-'path'-'samples')||
     jsonb_build_object('video',v?'path','samples',(select coalesce(jsonb_agg(f-'path'),'[]') from jsonb_array_elements(v->'samples') f)) end
     order by n),'[]') into rows
     from jsonb_array_elements(w->op) with ordinality as t(v,n)
     where n>coalesce((payload->>'offset')::int,0) and n<=coalesce((payload->>'offset')::int,0)+30;
   return rows;
 elsif op='frame' then
   if not exists(select from jsonb_array_elements(w->'evidence') e, jsonb_array_elements(e->'samples') s
     where s->>'id'=payload->>'id') then raise exception 'Not a case sample'; end if;
   -- Metadata alone cannot substantiate a visual claim. Track complete delivery
   -- of the sample, including a retry from any previously delivered offset.
   a:=coalesce((payload->>'offset')::int,0);
   update public.cos_investigation_frames set fetched_chars=greatest(fetched_chars,least(length(jpeg),a::int+24000))
     where case_id=job and frame_id=(payload->>'id')::uuid and a between 0 and fetched_chars
     returning jsonb_build_object('length',length(jpeg),'data',substr(jpeg,1+a::int,24000)) into rows;
   return coalesce(rows,'{"missing":true}');
 elsif op='follow' then
   -- Resolve each angle against this case. A reported lead cannot supply an endpoint,
   -- camera name or time range beyond the location and time already verified.
   if jsonb_typeof(payload->'requests') is distinct from 'array' or
      jsonb_array_length(payload->'requests') not between 1 and 12 or
      coalesce((w->>'round')::int,0)>=2 then raise exception 'Follow-up limit reached'; end if;
   rows:='[]';
   for x in select * from jsonb_array_elements(payload->'requests') loop
     select c into cam from jsonb_array_elements(w->'cameras') c where c->>'id'=x->>'cameraId';
     a:=(x->>'begin')::bigint;
     if cam is null or a is null or a<(w->>'begin')::bigint or a+30>(w->>'end')::bigint or
        (x ? 'channel' and not coalesce((x->>'channel')::int between 1 and 32,false))
        then raise exception 'Follow-up needs a camera and 30 seconds within this verified case'; end if;
     rows:=rows||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('cameraId',cam->'id',
       'unit',cam->'unit','camera',concat(cam->>'unit',' · ',cam->>'camera',
         case when x ? 'channel' then ' · Ch '||(x->>'channel') else '' end),
       'begin',a,'seconds',30,'channel',(x->>'channel')::int)));
   end loop;
   w:=w||jsonb_build_object('round',coalesce((w->>'round')::int,0)+1,'tasks',rows,'total',jsonb_array_length(rows));
   update public.cos_investigations set work=w,phase='collect',stage='Checking additional angles and times',progress=85 where id=job;
 elsif op='draft' then
   if jsonb_typeof(payload->'observations') is distinct from 'array' or exists(
      select from unnest(array['summary','monitoring','customer','coverage']) k
      where coalesce(length(trim(payload->>k)),0) not between 8 and 10000)
     then raise exception 'Four report sections and an observations array are required'; end if;
   if concat(payload->>'customer',' ',payload->>'coverage')~*'(watchful|becklar|star4live|supabase|eyeforce|reconeyez|avigilon|https?://|@|token=)'
     then raise exception 'Remove internal details from the customer report'; end if;
   rows:='[]'; reviewed:=0; available:=0;
   for rec in select * from jsonb_array_elements(w->'evidence') loop
     if jsonb_array_length(rec->'samples')>0 then available:=available+1; end if;
     select s->>'id', o->>'caption' into picked,cap
       from jsonb_array_elements(rec->'samples') s, jsonb_array_elements(payload->'observations') o
       where s->>'id'=o->>'frame' and length(trim(o->>'caption')) between 3 and 500
       and (o->>'caption')!~*'(watchful|becklar|star4live|supabase|eyeforce|reconeyez|avigilon|https?://|@|token=)'
       and exists(select from public.cos_investigation_frames f where f.case_id=job and f.frame_id=(s->>'id')::uuid and f.fetched_chars=length(f.jpeg))
       limit 1;
     if picked is not null then
       rec:=rec||jsonb_build_object('selected',picked,'caption',cap);
       reviewed:=reviewed+1;
     end if;
     rows:=rows||jsonb_build_array(rec);
   end loop;
   if reviewed<>jsonb_array_length(payload->'observations') then raise exception 'Use one valid reviewed frame per represented entry'; end if;
   if reviewed<available and coalesce(length(trim(payload->>'missing')),0)<8 then
      raise exception 'Identify remaining media and coverage gaps'; end if;
   w:=jsonb_set(w,'{evidence}',rows);
   if length(trim(payload->>'missing'))>0 then w:=jsonb_set(w,'{gaps}',(w->'gaps')||jsonb_build_array(left(payload->>'missing',2500))); end if;
   w:=w||jsonb_build_object('report',jsonb_build_object('summary',payload->>'summary','customer',payload->>'customer',
     'monitoring',payload->>'monitoring','coverage',
     format('Selected stills reviewed from %s of %s available image or clip entries. This is a sampled review. Camera times may differ. ',reviewed,jsonb_array_length(rows))||(payload->>'coverage')));
   if reviewed=0 then
     update public.cos_investigations set phase='done',status='needs_input',progress=90,work=w,
       stage='Visual evidence missing',question='No visual evidence could be verified. See the partial findings and gaps. Confirm the location and time or retry collection.' where id=job;
   else
     update public.cos_investigations set phase='done',status='ready',progress=100,work=w,
       stage=case when jsonb_array_length(w->'gaps')>0 then 'Draft ready with coverage gaps' else 'Draft ready for approval' end where id=job;
   end if;
 else raise exception 'Invalid operation or missing details'; end if;
 return (select jsonb_build_object('status',status,'revision',revision,'stage',stage) from public.cos_investigations where id=job);
end $fn$;
revoke all on function app_private.investigator(text,uuid,int,jsonb) from public,anon,authenticated,service_role;
