-- Read-only, limited pilot report. Never expose endpoints, serial/product IDs,
-- credentials, raw audit JSON, or media. Only the authenticated report worker
-- may execute this RPC; the ledger remains private. No collection/mail changes.
create function public.cos_sd_playback_report_v1(p_day date)
returns jsonb language sql stable security definer set search_path='' as $fn$
with roster as materialized (
 select t.camera_device_id,t.unit_key,t.camera,t.kind,t.serial,t.product,t.host,t.hold,r.audit
 from public.cos_sd_roster_v3(p_day) t
 left join app_private.sd_check_results r on r.day=p_day and r.camera_device_id=t.camera_device_id
 where p_day between date '2026-12-20' and date '2026-12-21'
 and p_day < (now() at time zone 'America/Chicago')::date
 and t.placement='FIELD' and t.unit_key in ('HELIOS 007','HELIOS 020','RANGER 022','SPOTTER 204','SPOTTER 221','SPOTTER 268')
), expected as (
 select t.*,c.channel from roster t
 cross join lateral (
  select distinct (j->>'n')::int channel from jsonb_array_elements(
    case when jsonb_typeof(t.audit->'channels')='array' then t.audit->'channels' else '[]'::jsonb end ||
    case when jsonb_typeof(t.audit->'unknown')='array' then t.audit->'unknown' else '[]'::jsonb end
  ) j where t.kind='recorder' and j->>'n'~'^[0-9]{1,2}$' and (j->>'n')::int between 1 and 32
  union select 0 where t.kind<>'recorder' or (
    not exists(select from jsonb_array_elements(case when jsonb_typeof(t.audit->'channels')='array' then t.audit->'channels' else '[]'::jsonb end))
    and not exists(select from jsonb_array_elements(case when jsonb_typeof(t.audit->'unknown')='array' then t.audit->'unknown' else '[]'::jsonb end)))
 ) c
), latest as (
 select distinct on (a.camera_device_id,a.channel) a.*,count(*) over(partition by a.camera_device_id,a.channel) attempts
 from app_private.sd_playback_pilot a where a.day=p_day
 order by a.camera_device_id,a.channel,a.started_at desc,a.id desc
), joined as (
 select t.camera_device_id,t.unit_key,t.camera,t.channel,t.kind,a.started_at,a.completed_at,a.attempts,a.evidence,
 case when t.hold is not null or t.serial is null or t.product is null then 'identity_hold'
      when a.id is not null and (a.serial is distinct from t.serial or a.product is distinct from t.product or a.host is distinct from t.host) then 'assignment_changed'
      when a.state='claimed' and a.started_at<=now()-interval '4 minutes' then 'worker_did_not_finish'
      else null end hold_reason,
 coalesce(a.state,'not_tested') saved_state
 from expected t left join latest a on a.camera_device_id=t.camera_device_id and a.channel=t.channel
), rows as (
 select jsonb_build_object(
 'id',camera_device_id,'unit',unit_key,'camera',camera,'channel',channel,'recorder',kind='recorder',
 'state',case when hold_reason is not null then 'unverified' else saved_state end,
 'reason',coalesce(hold_reason,case when evidence->>'reason' in (
  'all_sample_frames_decoded','verified_empty_recording_index','recording_index_unverified','channel_index_unverified','identity_hold','provider_unverified','live_identity_unverified','access_refused','read_unverified','worker_did_not_finish','claim_or_assignment_changed','incomplete_transfer','byte_limit','missing_codec_headers','unsupported_dimensions','unsupported_avc_extension','codec_headers_changed','no_usable_picture_sequence','malformed_rtp_video','rtp_sequence_discontinuity','incomplete_or_discontinuous_clip','decode_resource_budget','decode_worker_unavailable','strict_decoder_unavailable','incomplete_decode','decoder_failed','decode_frame_failed','decode_packet_failed','decode_flush_failed','invalid_decoded_frame','native_decode_api_unavailable','no_usable_sample_window','replay_connection_unverified','connection_unverified','saved_login_unavailable','audit_save_failed','channel_assignment_unverified','identity_or_endpoint_hold','packet_loss'
 ) then evidence->>'reason' end),
 'attempts',coalesce(attempts,0),'startedAt',started_at,'completedAt',completed_at,
 'frames',case when hold_reason is null and jsonb_typeof(evidence->'frames')='number' then evidence->'frames' end,
 'decoded',case when hold_reason is null and jsonb_typeof(evidence->'decoded')='number' then evidence->'decoded' end,
 'seconds',case when hold_reason is null and jsonb_typeof(evidence->'seconds')='number' then evidence->'seconds' end,
 'width',case when hold_reason is null and jsonb_typeof(evidence->'width')='number' then evidence->'width' end,
 'height',case when hold_reason is null and jsonb_typeof(evidence->'height')='number' then evidence->'height' end,
 'decodeReason',case when hold_reason is null and evidence->>'decode_reason' in ('decode_resource_budget','decode_worker_unavailable','decoder_failed','decode_frame_failed','decode_packet_failed','decode_flush_failed','invalid_decoded_frame','native_decode_api_unavailable') then evidence->>'decode_reason' end,
 'transferReason',case when hold_reason is null and evidence->>'transfer_reason' in ('byte_limit','time_limit','picture_limit','unreliable_clock','describe_rejected','setup_rejected','play_rejected','transport_unverified','video_track_unverified','stream_ended','replay_auth_failed','protocol_or_transfer_unverified') then evidence->>'transfer_reason' end
 ) row,unit_key,camera,channel from joined
)
select jsonb_build_object('day',p_day,'scope',case when p_day between date '2026-12-20' and date '2026-12-21' and p_day < (now() at time zone 'America/Chicago')::date then 'pilot' else 'not_scheduled' end,
'rows',coalesce((select jsonb_agg(row order by unit_key,camera,channel) from rows),'[]'::jsonb));
$fn$;
revoke all on function public.cos_sd_playback_report_v1(date) from public,anon,authenticated;
grant execute on function public.cos_sd_playback_report_v1(date) to service_role;
