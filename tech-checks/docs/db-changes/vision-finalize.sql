-- Package only the currently reviewed revision. The reports and source media
-- remain private, previous snapshots stay intact, and only the owner API approves.
create or replace function app_private.vision_file(job uuid, rev int, path text, ext text) returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce(path ~ ('^'||job::text||'/vision/'||rev||'/[0-9a-f]{64}\.'||ext||'$')
    and exists(select from storage.objects o where bucket_id='cos-investigations' and o.name=path
      and (o.metadata->>'size')::bigint>0),false)
$$;
revoke all on function app_private.vision_file(uuid,int,text,text) from public,anon,authenticated,service_role;

create or replace function app_private.vision_finish(job uuid, rev int, payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.cos_investigations; w jsonb; e jsonb; o jsonb; sample jsonb; asset jsonb; frames jsonb:='[]';
 pack jsonb; brief jsonb; headline text; stage_name text; secs numeric; off_s numeric; first_s numeric; instant numeric;
 key_count integer:=0; clips integer:=0; reviewed integer:=0; missed integer:=0; n integer;
begin
 select * into j from public.cos_investigations where id=job and revision=rev and approved_at is null
  and ((status='running' and phase='review') or (status='ready' and phase='done'))
  and app_private.investigation_owner(owner_id) for update;
 if not found then return '{"stale":true}'; end if;
 w:=j.work; pack:=payload->'files'; brief:=payload->'report';
 if jsonb_typeof(payload->'observations') is distinct from 'array' or
   coalesce(length(trim(payload->>'shortSite')),0) not between 2 and 110 or
   exists(select from unnest(array['summary','monitoring','customer','coverage','response','findings','confirmed','possible','questions']) k
     where jsonb_typeof(brief->k) is distinct from 'string' or length(trim(brief->>k)) not between 3 and 10000) or
   not app_private.vision_file(job,rev,pack->>'pdf','pdf') then raise exception 'Incomplete Vision package'; end if;
 if (brief::text||' '||(payload->>'shortSite')||' '||coalesce(payload->>'missing','')) ~*
   '(watchful|becklar|\mstages\M|supabase|inhand|eyeforce|reconeyez|avigilon|star4live|gpt|https?://|www\.|@|token=)' then
     raise exception 'Remove private report references'; end if;
 if pack?'video' and not app_private.vision_file(job,rev,pack->>'video','mp4') then raise exception 'Unverified compilation'; end if;
 for e in select * from jsonb_array_elements(w->'evidence') loop
   o:=null;
   select x into o from jsonb_array_elements(payload->'observations') x where x->>'id'=e->>'id';
   if o is null then
     missed:=missed+1;
     frames:=frames||jsonb_build_array(e||'{"key":false}'::jsonb);
     continue;
   end if;
   reviewed:=reviewed+1;
   select x into sample from jsonb_array_elements(e->'samples') x where x->>'id'=o->>'frame';
   if sample is null or not (coalesce(e->>'selected'=o->>'frame',false) or
      exists(select from public.cos_investigation_frames f where f.case_id=job and f.frame_id=(o->>'frame')::uuid
        and f.fetched_chars=length(f.jpeg))) then raise exception 'Use a retrieved case frame'; end if;
   if coalesce(length(trim(o->>'caption')),0) not between 3 and 500 or
     concat(o->>'caption',' ',o->>'headline',' ',o->>'event') ~* '(watchful|becklar|\mstages\M|supabase|inhand|eyeforce|reconeyez|avigilon|star4live|gpt|https?://|www\.|@|token=)' then
       raise exception 'Invalid caption'; end if;
   e:=e||jsonb_build_object('selected',sample->>'id','caption',trim(o->>'caption'),'key',false);
   if o->>'playbackPath' is not null then
     if not app_private.vision_file(job,rev,o->>'playbackPath','mp4') or (o->>'playbackSeconds') is null or
        (o->>'playbackSeconds')::numeric not between .01 and 180 then raise exception 'Invalid playback copy'; end if;
     e:=e||jsonb_build_object('playbackSha256',split_part(split_part(o->>'playbackPath','/',4),'.',1),'playbackPath',o->>'playbackPath','playbackSeconds',(o->>'playbackSeconds')::numeric);
   end if;
   if not coalesce((o->>'key')::boolean,false) and o->>'offset' is not null then
     off_s:=(o->>'offset')::numeric;
     if off_s<0 or off_s>=coalesce((e->>'playbackSeconds')::numeric,(e->>'seconds')::numeric,0) then
       raise exception 'Archive picture outside clip'; end if;
     e:=e||jsonb_build_object('offset',off_s);
   end if;
   if coalesce((o->>'key')::boolean,false) then
     key_count:=key_count+1;
     headline:=trim(o->>'headline');
     if coalesce(length(headline),0) not between 3 and 180 or length(o->>'event')>100 or
       not app_private.vision_file(job,rev,o->>'posterPath','jpg') then raise exception 'Incomplete highlighted event'; end if;
     if o->>'clock' is not null then
       instant:=extract(epoch from (o->>'clock')::timestamptz);
       if (o->>'clock') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' or instant < (w->>'begin')::bigint-120 or instant>(w->>'end')::bigint+120
        then raise exception 'Check camera clock and incident date'; end if;
     end if;
     secs:=coalesce((e->>'playbackSeconds')::numeric,(e->>'seconds')::numeric,0);
     off_s:=(o->>'offset')::numeric; first_s:=(o->>'previewStart')::numeric;
     if first_s is not null and secs<=0 then raise exception 'No recording for preview'; end if;
     if secs>0 and (off_s is null or off_s<0 or off_s>=secs+.001) then raise exception 'Picture outside clip'; end if;
     if first_s is not null then
       if first_s<0 or first_s+5>secs+.001 or off_s<first_s or off_s>=first_s+5 or
          (coalesce((e->>'posterOnly')::boolean,false) and e->>'playbackPath' is null)
          or exists(select from jsonb_array_elements_text(e->'breaks') c where c::numeric>first_s and c::numeric<first_s+5)
          then raise exception 'Preview crosses a gap or omits the selected picture'; end if;
       clips:=clips+1;
     end if;
     e:=(e-'clock'-'previewStart'-'offset'-'event')||jsonb_strip_nulls(jsonb_build_object(
       'key',true,'posterPath',o->>'posterPath','headline',headline,'event',o->>'event','clock',o->>'clock',
       'previewStart',first_s,'offset',off_s,'posterOnly',first_s is null and secs>=5));
   end if;
   frames:=frames||jsonb_build_array(e);
 end loop;
 if reviewed<>jsonb_array_length(payload->'observations') or key_count not between 1 and 48 or
   (missed>0 and coalesce(length(payload->>'missing'),0)<8) or (clips>0) is distinct from (pack?'video')
   or clips is distinct from (payload->>'clips')::integer then raise exception 'Check the evidence manifest'; end if;
 if length(trim(payload->>'missing'))>0 then
   w:=jsonb_set(w,'{gaps}',coalesce(w->'gaps','[]'::jsonb)||jsonb_build_array(left(payload->>'missing',2500))); end if;
 w:=w||jsonb_build_object('evidence',frames,'shortSite',trim(payload->>'shortSite'),'report',brief,
   'files',jsonb_strip_nulls(jsonb_build_object('pdf',pack->>'pdf','video',pack->>'video')),
   'reviewed',reviewed,'compilationSeconds',clips*5);
 stage_name:=case when jsonb_array_length(w->'gaps')>0 then 'Vision review ready with coverage gaps' else 'Vision review ready for approval' end;
 update public.cos_investigations set work=w,phase='done',status='ready',progress=100,lease_until=null,stage=stage_name
  where id=job returning revision into n;
 -- A subsequent re-render can keep the same stage name. Preserve it too.
 insert into public.cos_investigation_history(case_id,revision,owner_id,stage,status,snapshot)
  values(job,n,j.owner_id,stage_name,'ready',w) on conflict do nothing;
 return jsonb_build_object('status','ready','revision',n,'highlights',key_count,'reviewed',reviewed,'clips',clips);
end $$;
revoke all on function app_private.vision_finish(uuid,int,jsonb) from public,anon,authenticated,service_role;
