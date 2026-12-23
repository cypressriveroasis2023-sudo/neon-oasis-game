-- Server-to-server access for the bound owner's submitted cases. Private SQL only.
-- Rollback: withdraw cos-vision-files and the vision_* functions; retain saved files.
create table app_private.vision_transport_key (
  singleton boolean primary key check(singleton), value bytea not null
);
insert into app_private.vision_transport_key values(true,extensions.gen_random_bytes(32));
revoke all on app_private.vision_transport_key from public,anon,authenticated,service_role;
create function public.cos_vision_authorized(grant_text text,proof text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(length(grant_text)<481 and split_part(grant_text,'|',1) in ('read','write')
  and abs(extract(epoch from now())-split_part(grant_text,'|',2)::bigint)<=60
  and extensions.digest(convert_to(proof,'UTF8'),'sha256')=
      extensions.digest(convert_to(encode(extensions.hmac(convert_to(grant_text,'UTF8'),value,'sha256'),'hex'),'UTF8'),'sha256'),false)
 from app_private.vision_transport_key where singleton
$$;
revoke all on function public.cos_vision_authorized(text,text) from public,anon,authenticated;
grant execute on function public.cos_vision_authorized(text,text) to service_role;

create function app_private.vision_transport(op text, object_name text, data bytea default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare g text; proof text; r extensions.http_response;
begin
 if op not in ('read','write') or object_name!~'^[a-f0-9-]{36}/[A-Za-z0-9_./-]+$' or object_name like '%..%' then
   raise exception 'Invalid private media path'; end if;
 g:=op||'|'||floor(extract(epoch from clock_timestamp()))||'|'||object_name;
 select encode(extensions.hmac(convert_to(g,'UTF8'),value,'sha256'),'hex') into proof from app_private.vision_transport_key;
 perform set_config('http.curlopt_timeout_msec','45000',true);
 r:=extensions.http(('POST','https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-vision-files',
   array[extensions.http_header('x-vision-grant',g), extensions.http_header('x-vision-proof',proof)],
   'application/octet-stream',coalesce(extensions.bytea_to_text(data),''))::extensions.http_request);
 if r.status<>200 then raise exception 'Vision private transfer failed (%)',r.status; end if;
 return r.content::jsonb;
end $$;
revoke all on function app_private.vision_transport(text,text,bytea) from public,anon,authenticated,service_role;

create function app_private.vision_read(job uuid, rev int, entry_id uuid, frame_id uuid default null, pos int default 0)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare e jsonb; path text; link text; r extensions.http_response; bytes bytea; total integer; last_pos int;
begin
 if pos is null or pos<0 then raise exception 'Invalid offset'; end if;
 select v into e from public.cos_investigations j, jsonb_array_elements(j.work->'evidence') v
  where j.id=job and j.revision=rev and app_private.investigation_owner(j.owner_id) and
   ((j.status='running' and j.phase='review') or j.status='ready') and v->>'id'=entry_id::text;
 if e is null then return '{"stale":true}'; end if;
 if frame_id is null then path:=e->>'path';
 else select s->>'path' into path from jsonb_array_elements(e->'samples') s where s->>'id'=frame_id::text;
 end if;
 if path is null or not starts_with(path,job::text||'/') then raise exception 'Media unavailable'; end if;
 select (metadata->>'size')::int into total from storage.objects where bucket_id='cos-investigations' and name=path;
 if total is null or pos>=total or total>125829120 then raise exception 'Invalid media bounds'; end if;
 last_pos:=least(pos+3145727,total-1);
 link:=app_private.vision_transport('read',path)->>'url';
 if link is null or not starts_with(link,'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/'||job::text||'/') then
    raise exception 'Unexpected storage response'; end if;
 r:=extensions.http(('GET',link,array[extensions.http_header('Range','bytes='||pos||'-'||last_pos)],null,null)::extensions.http_request);
 if r.status not in (200,206) then raise exception 'Recording unavailable (%)',r.status; end if;
 bytes:=extensions.text_to_bytea(r.content);
 if length(bytes)<>last_pos-pos+1 then raise exception 'Incomplete recording'; end if;
 return jsonb_build_object('bytes',total,'position',pos,'data',replace(encode(bytes,'base64'),chr(10),''));
end $$;
revoke all on function app_private.vision_read(uuid,int,uuid,uuid,int) from public,anon,authenticated,service_role;

create table app_private.vision_parts (
 job uuid, rev integer, file_id text, part int check(part between 0 and 63), content bytea not null,
 created_at timestamptz default now(), primary key(job,rev,file_id,part)
);
revoke all on app_private.vision_parts from public,anon,authenticated,service_role;
create function app_private.vision_write(job_id uuid, version_no int, file_name text, part_no int,
  chunk text, final_sha text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare f bytea; dst text; sig text; reply jsonb;
begin
 if not exists(select from public.cos_investigations j where j.id=job_id and j.revision=version_no
   and app_private.investigation_owner(j.owner_id) and ((j.status='running' and j.phase='review') or j.status='ready')
   and (file_name in ('report.pdf','video.mp4') or exists(
     select from jsonb_array_elements(j.work->'evidence') e where (e->>'id')||'.jpg'=file_name)))
 then return '{"stale":true}'; end if;
 if part_no is null or chunk is null or length(chunk) not between 4 and 1400000 then raise exception 'Invalid part'; end if;
 delete from app_private.vision_parts where created_at<now()-interval '1 day';
 insert into app_private.vision_parts(job,rev,file_id,part,content) values(job_id,version_no,file_name,part_no,decode(chunk,'base64'))
 on conflict(job,rev,file_id,part) do update set content=excluded.content,created_at=now();
 if final_sha is null then return jsonb_build_object('saved',part_no); end if;
 select string_agg(content,''::bytea order by part) into f from app_private.vision_parts
 where job=job_id and rev=version_no and file_id=file_name and part<=part_no having count(*)=part_no+1;
 sig:=encode(extensions.digest(f,'sha256'),'hex');
 if f is null or length(f)>33554432 or final_sha<>sig then raise exception 'Artifact length or digest mismatch'; end if;
 dst:=job_id::text||'/vision/'||version_no||'/'||sig||'.'||split_part(file_name,'.',2);
 reply:=app_private.vision_transport('write',dst,f);
 if (reply->>'sha256') is distinct from sig or (reply->>'bytes')::int is distinct from length(f)
 then raise exception 'Upload not verified'; end if;
 delete from app_private.vision_parts where job=job_id and rev=version_no and file_id=file_name;
 return jsonb_build_object('path',dst,'bytes',length(f),'sha256',sig);
end $$;
revoke all on function app_private.vision_write(uuid,int,text,int,text,text) from public,anon,authenticated,service_role;
update storage.buckets set allowed_mime_types=array['image/jpeg','video/mp4','application/pdf']
where id='cos-investigations' and not public;

grant select on public.cos_investigation_history to service_role;
alter table public.cos_investigations alter column stage set default 'Vision will investigate';

