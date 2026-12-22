// The recording-index result and the actual sample decode are independent.
export type PlaybackState='verified'|'no_index'|'unverified'|'claimed'|'not_tested';
export type PlaybackRow={id:number;unit:string;camera:string;channel:number;recorder:boolean;state:PlaybackState;reason:string|null;attempts:number;startedAt:string|null;completedAt:string|null;frames:number|null;decoded:number|null;seconds:number|null;width:number|null;height:number|null;decodeReason:string|null;transferReason:string|null};
export type PlaybackReport={day:string;scope:'pilot'|'not_scheduled';rows:PlaybackRow[]};
export const isPlaybackPilotDay=(day:string)=>day==='2026-12-20'||day==='2026-12-21';
const states=new Set(['verified','no_index','unverified','claimed','not_tested']);
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
const str=(v:unknown)=>typeof v==='string'?v.slice(0,100):null;
export function parsePlaybackReport(v:any,day:string):PlaybackReport|null {
  if(v?.day!==day||!['pilot','not_scheduled'].includes(v.scope)||!Array.isArray(v.rows)||v.rows.length>200)return null;
  const rows:PlaybackRow[]=[],keys=new Set<string>();
  for(const x of v.rows){
    if(!Number.isSafeInteger(x?.id)||x.id<1||typeof x.unit!=='string'||typeof x.camera!=='string'||!Number.isInteger(x.channel)||x.channel<0||x.channel>32||!states.has(x.state)||!Number.isInteger(x.attempts)||x.attempts<0||x.attempts>2)return null;
    const key=x.id+':'+x.channel;if(keys.has(key))return null;keys.add(key);
    const frames=number(x.frames),decoded=number(x.decoded),seconds=number(x.seconds);
    // Never promote a malformed or contradictory response to Verified.
    if(x.state==='verified'&&(frames===null||frames<6||decoded!==frames||seconds===null||seconds<4.5||seconds>5.75||x.reason!=='all_sample_frames_decoded'))return null;
    if(x.state==='no_index'&&x.reason!=='verified_empty_recording_index')return null;
    rows.push({id:x.id,unit:x.unit.slice(0,80),camera:x.camera.slice(0,80),channel:x.channel,recorder:x.recorder===true,state:x.state,reason:str(x.reason),attempts:x.attempts,
      startedAt:str(x.startedAt),completedAt:str(x.completedAt),frames,decoded,seconds,width:number(x.width),height:number(x.height),decodeReason:str(x.decodeReason),transferReason:str(x.transferReason)});
  }
  if(v.scope==='not_scheduled'&&rows.length)return null;
  return {day,scope:v.scope,rows};
}
export const playbackWords:Record<PlaybackState,string>={verified:'Verified sample',no_index:'Empty recording index',unverified:'Unverified',claimed:'Testing',not_tested:'Not tested'};
const reasons:Record<string,string>={
 all_sample_frames_decoded:'All sample frames decoded',verified_empty_recording_index:'Recording list returned no recordings; not a physical card diagnosis',
 recording_index_unverified:'Recording index could not be verified',channel_index_unverified:'Channel recording index could not be verified',
 provider_unverified:'Camera connection not recently verified',identity_hold:'Camera identity on hold',assignment_changed:'Camera assignment changed since check',
 claim_or_assignment_changed:'Camera assignment or source audit changed',live_identity_unverified:'Live camera identity could not be verified',
 access_refused:'Camera access refused',saved_login_unavailable:'Saved camera access unavailable',connection_unverified:'Camera connection unverified',
 incomplete_transfer:'Recording transfer incomplete',byte_limit:'Cellular read limit reached',time_limit:'Transfer time limit reached',
 picture_limit:'Picture limit reached',unreliable_clock:'Recording timestamps unreliable',describe_rejected:'Recording description rejected',
 setup_rejected:'Playback connection setup rejected',play_rejected:'Playback request rejected',transport_unverified:'Playback transport unverified',
 video_track_unverified:'Video track unverified',stream_ended:'Stream ended before sample completed',replay_auth_failed:'Replay authorization failed',
 protocol_or_transfer_unverified:'Playback protocol or transfer unverified',no_usable_sample_window:'No usable indexed sample window',
 replay_connection_unverified:'Playback connection unverified',incomplete_or_discontinuous_clip:'Sample duration or timestamps discontinuous',
 malformed_rtp_video:'Invalid video packet detected',rtp_sequence_discontinuity:'Recorded video packet sequence discontinuous',packet_loss:'Video packet loss detected',
 decode_resource_budget:'Decoder resource limit reached',decode_worker_unavailable:'Decoder worker unavailable',decoder_failed:'Decoder could not complete',
 decode_frame_failed:'A video frame could not decode',decode_packet_failed:'A video packet could not decode',decode_flush_failed:'Decoder did not finish',
 invalid_decoded_frame:'Decoded frame did not match sample',native_decode_api_unavailable:'Strict decoder unavailable',strict_decoder_unavailable:'Strict decoder unavailable',
 incomplete_decode:'Not all sample frames decoded',missing_codec_headers:'Missing video codec headers',unsupported_dimensions:'Video dimensions unsupported',
 unsupported_avc_extension:'Video codec extension unsupported',codec_headers_changed:'Video codec headers changed',no_usable_picture_sequence:'No usable picture sequence',
 worker_did_not_finish:'Worker did not finish',audit_save_failed:'Audit could not be saved',read_unverified:'Read could not be verified',
 channel_assignment_unverified:'Channel assignment unverified',identity_or_endpoint_hold:'Camera identity or connection held'
};
export function playbackDetail(row:PlaybackRow):string {
  if(row.state==='not_tested')return 'Awaiting an automatic pilot check';
  if(row.state==='claimed')return 'Automatic check in progress';
  const parts=[reasons[row.reason??'']||'Playback result not verified'];
  for(const code of [row.transferReason,row.decodeReason])if(code&&code!==row.reason&&reasons[code])parts.push(reasons[code]);
  if(row.decoded!==null&&row.frames!==null)parts.push(row.decoded+' of '+row.frames+' frames decoded');
  if(row.seconds!==null&&row.seconds>0)parts.push(row.seconds.toFixed(2)+' s continuous sample');
  if(row.width&&row.height)parts.push(row.width+' × '+row.height);
  return parts.join(' · ');
}
export function playbackTally(rows:PlaybackRow[]) {
  const counts={verified:0,no_index:0,unverified:0,claimed:0,not_tested:0};
  for(const row of rows)counts[row.state]++;
  return counts;
}
export const playbackName=(r:PlaybackRow)=>r.recorder?(r.channel?'Channel '+r.channel:'Channels not confirmed'):r.camera;
export function playbackRows(report:PlaybackReport|null|undefined,match:(unit:string)=>boolean) {
  const order:Record<PlaybackState,number>={no_index:0,unverified:1,claimed:2,not_tested:3,verified:4};
  return (report?.rows??[]).filter(r=>match(r.unit)).sort((a,b)=>order[a.state]-order[b.state]||a.unit.localeCompare(b.unit,undefined,{numeric:true})||a.channel-b.channel||a.camera.localeCompare(b.camera,undefined,{numeric:true}));
}
