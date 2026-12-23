import WatchfulStatusCard from './WatchfulStatusCard';
import HeliosPowerDetails from './HeliosPowerDetails';
import MhelpUnitRefresh from './MhelpUnitRefresh';
import OwnerIdentityReview from './OwnerIdentityReview';
import {type LinkedUnitObservation,type VerifiedUnitIdentity} from './verifiedUnitIdentity';
import {useEffect,useMemo,useRef,useState} from 'react';
import UnitDiagnosticReport from './UnitDiagnosticReport';
import {cameraCardLinks,cameraCardTimes,cameraIpEditLinks,unitCardPath} from './cameraCardActions';
import {CAMERA_AUTO_REFRESH_MS} from './refreshCadence';
import {savedConnectionObservation} from './savedConnectionObservation';
import {sniperShopGroup,cameraOverview,resourceBreakdown,cameraFamily,cameraResourcePath,cameraUnitStatusLabel,cameraUnitDisplayState,healthWithFieldInventory,type CameraUnitGroup} from './cameraHealthCounts';
import {cameraColors,cameraTime,fieldCameraHealth,canonicalCameraUnit,unitDiagnosticsPath,type Health,type FieldHealthUnit} from './fieldCameraHealth';
import {cameraFieldProducts} from './cameraFieldProducts';
import {providerState,cameraState,resourceKind,reconTimestamp,type CameraEvidence,cameraEvidenceLabel,serviceEvidenceLabel,observationAge,type CameraRow,type UnitEvidence,type ReconBatteryEvidence} from './cameraEvidence';
type Props={fieldMap?:unknown;healthReadSucceeded?:boolean;roster?:unknown;powerReadEnabled?:boolean;health:Health;now:number;units:FieldHealthUnit[]|null;createTicket?:(type:'SERVICE'|'PICKUP'|'DELIVERY'|'SWAP',id:string)=>void;canEditPlacement?:boolean;canEditConnection?:boolean;canReviewIdentity?:boolean;onIdentityChanged?:()=>void};
const statusColor=(state:string)=>state==='online'?cameraColors.online:state==='offline'?cameraColors.offline:state==='degraded'||state==='service'?'#f1c36d':cameraColors.unknown;
export function UnitEvidenceDetails({classification}:{classification:(UnitEvidence&{rows?:CameraRow[];observation?:LinkedUnitObservation;identityConflict?:string})|null}){
  if(!classification)return null;
  return <div className='camera-unit-evidence'><p className={'camera-status-pill camera-status-'+cameraUnitDisplayState(classification)} style={{color:statusColor(cameraUnitDisplayState(classification))}}>{cameraUnitStatusLabel(classification)}</p>{classification.identityConflict&&<p className='placement-warning'>EQUIPMENT LINK UNVERIFIED · {classification.identityConflict} Raw source observations below are not assigned to verified equipment.</p>}{classification.scope==='unknown'&&<p className='placement-warning'>LOCATION REVIEW · Field or shop placement is not verified.</p>}<p>{cameraEvidenceLabel(classification.observation?.cameraState||classification.cameraState)}. Expected channel coverage is not established.</p><p>{classification.fieldRecorderVerified?'Current Field recorder observation. Legacy inventory placement remains recorded separately.':['shop','inactive'].includes(classification.scope)?'Excluded from field operational totals. Saved connection observations remain available below.':serviceEvidenceLabel(classification.serviceState)+'. Service ports do not verify camera video.'}</p>{classification.recorderOffline&&<p role='note'>Recorder OFFLINE observation. Review the recorder separately from camera channel evidence.</p>}</div>;
}
export function ReconBatteryDetails({battery,now}:{battery?:ReconBatteryEvidence;now:number}){
  return <section className='recon-battery-evidence' aria-label='Recon battery health'><strong>Last reported battery</strong>
    <p>{battery?.percent!=null?Math.round(battery.percent)+'%':'Percentage not reported'}</p>
    {battery?.percent!=null&&<p>Level observed: {cameraTime(battery.percentObservedAt,now)} · {observationAge(battery.percentObservedAt,now)}</p>}
    <p>Battery condition: {battery?.status?battery.status.toUpperCase():'Not reported'}</p>
    {battery?.status&&<p>Condition observed: {cameraTime(battery.statusObservedAt,now)} · {observationAge(battery.statusObservedAt,now)}</p>}
    <small>Saved vendor readings. Refresh does not request a new battery measurement. Missing, invalid or older observation times do not verify the current battery.</small>
  </section>;
}
export function ReconProviderAreaDetails({identity,rows=[],now}:{identity?:VerifiedUnitIdentity;rows?:CameraRow[];now:number}){
  if(identity?.kind!=='reconeyez_area'||!identity.providerArea)return null;
  const area=identity.providerArea,states=rows.map(row=>cameraState(row,now));
  return <section aria-label='Reviewed Reconeyez provider-area association'><strong>Reviewed Recon II provider-area group</strong>{rows.length>0&&<p>{states.filter(state=>state==='online').length} of {area.detectorCount} detector records recently online · {states.filter(state=>state==='offline').length} offline · {states.filter(state=>!['online','offline'].includes(state)).length} unverified</p>}<p>{area.detectorCount} reported detectors · one uniquely identified bridge. Provider-area membership does not prove physical radio pairing or video coverage.</p><p>Inventory membership checked: {cameraTime(area.inventoryObservedAt,now)} · {observationAge(area.inventoryObservedAt,now)}</p><p>Bridge event last received: {cameraTime(area.bridgeLastEventAt,now)} · {observationAge(area.bridgeLastEventAt,now)}</p><small>Bridge contact is separate from detector and battery status. A bridge event never turns camera health green; silence is not a confirmed outage.</small></section>;
}
// The detector's event window is distinct from the camera/service polling window.
function detectorObservationAge(value:unknown,now:number){
  const stamp=reconTimestamp(value,now);
  const age=observationAge(value,now);
  return stamp.fresh?age.split(' · ')[0]+' · within 6-hour Recon event window':age;
}
function providerObservationAge(evidence:CameraEvidence,now:number){
  return evidence.source==='Reconeyez'&&evidence.resource==='detector'
    ?detectorObservationAge(evidence.observedAt,now):observationAge(evidence.observedAt,now);
}
function groupObservationAge(group:CameraUnitGroup,now:number){
  // Only apply the event window when this timestamp actually describes detector
  // evidence, never for IP/port or a mixed-source group.
  const timestamp=Date.parse(group.lastObservedAt||'');
  const rows=group.rows.filter(row=>!row.trackerOnly);
  return group.systemKind==='detector'&&rows.length>0&&rows.every(row=>row.evidence?.source==='Reconeyez'&&row.evidence?.resource==='detector')&&
    /camera\/detector|provider record/.test(group.lastObservedLabel)&&
    rows.some(row=>Date.parse(row.evidence?.observedAt||'')===timestamp)
    ?detectorObservationAge(group.lastObservedAt,now):observationAge(group.lastObservedAt,now);
}
export function CameraResourceObservations({rows,now,trusted=true,fieldRecorderObservation}:{rows:CameraRow[];now:number;trusted?:boolean;fieldRecorderObservation?:LinkedUnitObservation}){
  return <div className='camera-device-cards'>{rows.map(row=>{
    const evidence=row.evidence,service=row.serviceEvidence||(evidence?.kind==='service_port'?evidence:undefined),provider=trusted?(resourceKind(row)==='recorders'&&fieldRecorderObservation?.basis==='recorder'?fieldRecorderObservation.providerState:providerState(row,now)):'verifying',port=trusted?savedConnectionObservation(row,now):'verifying';
    const resourcePath=cameraResourcePath(row),diagnosticsPath=unitDiagnosticsPath({id:String(row.id),unitNumber:row.unit});
    const kind=resourceKind(row),resource=kind==='recorders'?'RECORDER':kind==='detectors'?'DETECTOR':kind==='cameras'?'CAMERA':'PROVIDER';
    return <article key={row.id}><div><strong>{row.name}</strong><b style={{color:statusColor(provider)}}>{resource} {provider==='verifying'?'NOT VERIFIED':provider.toUpperCase()}</b></div><p>{[row.type,row.organization].filter(Boolean).join(' · ')||'Resource type not verified'}</p>
      {evidence?.kind==='provider'?<><p>{evidence.source} · Last reported {resource.toLowerCase()} state: <b>{String(evidence.status||'unknown').toUpperCase()}</b></p><p>{cameraTime(evidence.observedAt,now)} · {providerObservationAge(evidence,now)}</p><small>Last recorded successful provider connection: {cameraTime(evidence.lastOnlineAt,now)}</small></>:<p>No verified provider camera/recorder observation.</p>}
      {evidence?.source==='Reconeyez'&&<><ReconBatteryDetails battery={trusted?row.batteryEvidence:undefined} now={now}/><p>Cloud-managed detector. Direct camera IP / ports are not provided by this integration.</p><a className='camera-resource-access' href='https://na.reconeyez.com' target='_blank' rel='noopener noreferrer'>Open Reconeyez Cloud ↗</a></>}
      {kind==='recorders'&&<p>Camera channel status unavailable from this recorder observation.</p>}
      {row.connection&&<section className='cos-saved-camera-ports' aria-label={row.name+' saved IP and ports'}><h4>Saved IP &amp; ports</h4><p>{row.connection.publicIp||'IP not recorded'}</p><div className='cos-port-pills'>{row.connection.ports.length?row.connection.ports.map(savedPort=><span key={savedPort}>Port {savedPort}</span>):<span>No ports recorded</span>}</div><small>Saved connection targets; a port number alone does not verify its protocol or video.</small></section>}<p>{serviceEvidenceLabel(port)}{service?' · '+service.source:''}</p>{service&&<><p>Last reported service result: {service.status.toUpperCase()} · {cameraTime(service.observedAt,now)} · {observationAge(service.observedAt,now)}</p><small>Last recorded service-port success: {cameraTime(service.lastOnlineAt,now)}. Service reachability is not camera-status proof.</small></>}
      {!resourcePath&&diagnosticsPath&&<a href={diagnosticsPath} target='_blank' rel='noopener noreferrer'>Find unit in Camera Health diagnostics ↗</a>}
      {resourcePath&&<a className="camera-resource-access" href={resourcePath} target="_blank" rel="noopener noreferrer">{evidence?.source==='Reconeyez'?'Open Recon details & history ↗':'Open saved IP / ports ↗'}</a>}
    </article>;
  })}</div>;
}
export function CameraCardActions({group,now,onDetails,canEditPlacement=false,canEditConnection=false}:{group:CameraUnitGroup;now:number;onDetails:()=>void;canEditPlacement?:boolean;canEditConnection?:boolean}){
  const times=cameraCardTimes(group.rows,now),links=cameraCardLinks(group.rows),edits=cameraIpEditLinks(group.rows);
  return <><div className='camera-card-times'>
    <p>Last successful connection: <b>{cameraTime(times.success?.success,now)}</b><small>{times.success?[times.success.name,times.success.source,'Historical success; not current status'].join(' · '):'No successful connection recorded'}</small></p>
    <p>{times.checked?.kind==='provider'?'Last provider observation':'Last check attempted'}: <b>{cameraTime(times.checked?.checked,now)}</b><small>{times.checked?[times.checked.name,times.checked.source].join(' · '):'No check recorded'}</small></p>
  </div><div className='camera-card-actions' aria-label={group.name+' quick actions'}>
    {links.map(link=><a key={link.url} href={link.url} target='_blank' rel='noopener noreferrer'>{link.label} ↗</a>)}
    {!links.length&&<button type='button' onClick={onDetails}>Camera access details</button>}
    <a href={unitCardPath(group.name)} target='_blank' rel='noopener noreferrer'>Troubleshoot</a>
    {!group.identityConflict&&<a href={'../../?fieldUnit='+encodeURIComponent(group.unitIdentity?.unitNumber||group.name)} target='_blank' rel='noopener noreferrer'>Fleet Dashboard</a>}
    {canEditPlacement&&group.linkedIdentity&&group.rows.some(row=>!row.trackerOnly)&&<a href={unitCardPath(group.name,'edit-field')} target='_blank' rel='noopener noreferrer'>{['shop','inactive'].includes(group.scope)?'Move to Field':'Edit field information'}</a>}
    {canEditConnection&&(edits.length===1?<a href={edits[0].url} target='_blank' rel='noopener noreferrer'>Edit IP address</a>:edits.length>1?<details><summary>Edit IP address</summary>{edits.map(link=><a key={link.url} href={link.url} target='_blank' rel='noopener noreferrer'>{link.name}</a>)}</details>:null)}
  </div></>;
}
export default function CameraHealthOverview({fieldMap,healthReadSucceeded=true,powerReadEnabled=true,health,now,units,createTicket,canEditPlacement=false,canEditConnection=false,canReviewIdentity=false,onIdentityChanged}:Props){
  const displayedHealth=useMemo(()=>healthWithFieldInventory(health,units||[],now),[health,units,now]);
  const overview=useMemo(()=>cameraOverview(displayedHealth,now,units||[]),[displayedHealth,now,units]);
  const fieldProducts=useMemo(()=>cameraFieldProducts(fieldMap,health,now,healthReadSucceeded),[fieldMap,health,now,healthReadSucceeded]);
  const fieldCounts=fieldProducts?.counts;
  const [family,setFamily]=useState('all');
  const [filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[selectedKey,setSelectedKey]=useState(''),[ticketType,setTicketType]=useState<'SERVICE'|'PICKUP'|'DELIVERY'|'SWAP'>('SERVICE');
  const dialog=useRef<HTMLDialogElement|null>(null),opener=useRef<HTMLElement|null>(null);
  const selected=overview.groups.find(group=>group.key===selectedKey);
  const matches=selected&&units?units.filter(unit=>{const info=fieldCameraHealth(unit,units,health,now);return info.identity==='matched'&&info.rows.length===selected.rows.length&&info.rows.every(row=>selected.rows.some(other=>String(row.id)===String(other.id)));}):[];
  const fieldUnit=matches.length===1?matches[0]:null;
  const inventoryMatches=selected&&units?units.filter(unit=>selected.unitIdentity?unit.id===selected.unitIdentity.unitId:canonicalCameraUnit(unit.unitNumber)&&canonicalCameraUnit(unit.unitNumber)===canonicalCameraUnit(selected.name)):[];
  const inventoryUnit=inventoryMatches.length===1?inventoryMatches[0]:null;
  const mappingAmbiguous=Boolean(selected&&units&&canonicalCameraUnit(selected.name)&&units.filter(unit=>canonicalCameraUnit(unit.unitNumber)===canonicalCameraUnit(selected.name)).length>1);
  const groups=overview.groups.filter(group=>{
    const active=['field','unknown'].includes(group.scope);
    const matches=(fieldProducts?.items||[]).filter(product=>product.status!=='not_applicable'&&group.unitIdentity&&product.linked?.unitId===group.unitIdentity.unitId);
    const product=matches.length===1?matches[0]:null;
    const field=product?{cameraState:product.status==='unverified'?'unknown':product.status}:null;
    const inFilter=filter==='provider-online'||filter==='provider-offline'?active&&cameraUnitDisplayState(group)===filter.slice(9):filter==='field'?Boolean(field):filter==='field-unknown'?field?.cameraState==='unknown':filter==='online'||filter==='offline'?field?.cameraState===filter:filter==='unlinked'?!group.linkedIdentity:!group.linkedIdentity?Boolean(group.identityConflict&&['all','unknown'].includes(filter)):
      filter==='shop'||filter==='inactive'?group.scope===filter:
      filter==='placement'?group.scope==='unknown':!active?false:
      filter==='operational'?Boolean(field&&['online','offline'].includes(field.cameraState)):
      filter==='all'?true:filter==='unknown'?group.scope==='unknown'||!['online','offline'].includes(cameraUnitDisplayState(group)||''):
      filter==='service'?group.serviceState==='online':filter==='service-failed'?group.serviceState==='offline':
      filter==='mixed'?group.providerState==='degraded':group.scope==='field'&&cameraUnitDisplayState(group)===filter;
    return inFilter&&cameraFamily(group.rows,family)&&[group.name,group.unitIdentity?.unitNumber,group.site,...group.rows.map(row=>row.name)].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });
  const close=()=>{setSelectedKey('');dialog.current?.close();opener.current?.focus({preventScroll:true});};
  useEffect(()=>{if(selectedKey&&selected){if(!dialog.current?.open)dialog.current?.showModal();}else if(selectedKey){setSelectedKey('');dialog.current?.close();}},[selectedKey,Boolean(selected)]);
  const open=(group:CameraUnitGroup)=>{opener.current=document.activeElement as HTMLElement;setTicketType('SERVICE');setSelectedKey(group.key);};
  const total=(key:'monitored'|'online'|'offline'|'unknown')=>fieldCounts?key==='monitored'?fieldCounts.online+fieldCounts.offline+fieldCounts.unverified:key==='unknown'?fieldCounts.unverified:fieldCounts[key]:'—';
  const productFilter=['field','field-unknown','online','offline','operational'].includes(filter);
  const products=(fieldProducts?.items||[]).filter(product=>product.status!=='not_applicable'
    &&(filter==='field'||filter==='field-unknown'&&product.status==='unverified'||filter==='operational'&&['online','offline'].includes(product.status)||product.status===filter)
    &&(family==='all'||family==='sniper'&&/sniper/i.test(product.unitNumber)||family==='camv'&&/cam\s*v/i.test(product.unitNumber)||family==='recon'&&/recon/i.test(product.unitNumber))
    &&[product.productId,product.unitNumber,product.customer,product.site].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  return <div className='camera-overview'>
    <div className='camera-overview-intro'><div><h3>Field camera units</h3><p>Same Field equipment scope and connectivity status as the Fleet map.</p></div><small>Updated<br/><b>{cameraTime(health.refreshedAt,now)}</b></small></div>
    {!fieldProducts&&<p role='alert'>Reviewed Field Product-ID inventory is unavailable. Field totals are withheld; provider observations remain separate below.</p>}{health.identityWarnings?.length? <p className='operations-error' role='alert'>{health.identityWarnings.length} saved equipment association(s) need review. Affected equipment links remain unverified; raw source observations do not establish an equipment match.</p>:null}
    {!overview.scopeVerified&&<p className='operations-error' role='alert'>Provider inventory scope is not verified by this response. Provider record totals stay unavailable until confirmed-field, unresolved, shop and inactive records reconcile.</p>}
    <div className='camera-unit-kpis' aria-label='Shared field unit health totals'>
      {[['monitored','Camera units','field'],['online','Online','online'],['offline','Offline','offline'],['unknown','Unverified','field-unknown']].map(([key,label,state])=><button key={key} className={'camera-unit-kpi '+(filter===state?'selected':'')} aria-pressed={filter===state} onClick={()=>setFilter(state)}><span>{label}</span><b className={'camera-status-'+key} style={key==='monitored'?{}:{color:cameraColors[key as keyof typeof cameraColors]}}>{total(key as 'monitored'|'online'|'offline'|'unknown')}</b></button>)}
    </div>
    <p className='camera-field-equation'>{total('online')} online + {total('offline')} offline + {total('unknown')} unverified = {total('monitored')} Field camera units. <span>Online and offline describe equipment connectivity and may reflect a recorder or connection. These are not camera-channel counts; a recorder offline observation does not confirm a camera-channel outage. Video is unverified.</span></p>
    <details className='camera-record-breakdown' aria-label='Individual camera coverage'><summary>Provider and camera record details</summary>
      <p>These are provider resource records, separate from the Field equipment totals above. {overview.operational.unknown} groups need health or placement review across the broader provider inventory.</p>
      <div className='camera-actual-count'><b>{overview.scopeVerified?overview.cameras.total:'—'}</b><div><strong>Reported camera records</strong><small>{overview.cameras.online} online · {overview.cameras.offline} offline · {overview.cameras.unknown} unverified</small></div></div>
      <p>{overview.kinds.detectors} detectors · {overview.kinds.recorders} recorders · {overview.kinds.unitInventory} unit inventory records{overview.kinds.other?' · '+overview.kinds.other+' other resources':''}</p>
      <p className='camera-unit-coverage'>Camera/detector evidence by active or unresolved unit: {overview.coverage.cameraOnline} online · {overview.coverage.cameraOffline} offline · {overview.coverage.cameraMixed} mixed/unverified · {overview.coverage.cameraUnavailable} with channel status unavailable.</p>
      <p className='camera-service-coverage'>{overview.coverage.serviceReachable} of {overview.coverage.review} systems needing provider review have reachable service ports. {overview.coverage.degraded} systems have mixed provider status.</p>
      <small>NVR status describes the recorder. Service-port status describes reachability. Neither establishes camera channel coverage. Counts describe reported records and never prove all cameras are healthy.</small>
      {overview.scopeVerified&&<details><summary>How these totals add up</summary><p>{displayedHealth.inventory!.allRecords} inventory records = {displayedHealth.inventory!.activeFieldRecords} confirmed-field records + {displayedHealth.inventory!.activeShopRecords} shop/root records + {displayedHealth.inventory!.inactiveRecords} inactive records + {displayedHealth.inventory!.unknownScopeRecords||0} location-review records.</p><p>{overview.scopes.field} confirmed-field units + {overview.scopes.unknown} location-review units = {overview.summary.monitored} active / unresolved unit groups. {overview.scopes.shop} shop/root and {overview.scopes.inactive} inactive unit groups are excluded from operational totals.</p><p>{overview.summary.online} provider online + {overview.summary.offline} provider offline + {overview.summary.unknown} provider review = {overview.summary.monitored} groups. Mixed provider observations remain in review, even when individual camera outages are present. {overview.records} resource records are grouped by exact saved unit key.</p>{overview.unlinked>0&&<p>{overview.unlinked} resources have no unambiguous saved unit key and are excluded from unit totals.</p>}{displayedHealth.coverageNote&&<p>{displayedHealth.coverageNote}</p>}</details>}
    </details>
    <div className='camera-overview-toolbar'><input aria-label='Search Camera Health units' placeholder='Search unit, site or device…' value={search} onChange={event=>setSearch(event.target.value)}/><select aria-label='Camera Health equipment family' value={family} onChange={event=>{setFamily(event.target.value);setFilter('all');}}><option value='all'>All equipment families</option><option value='sniper'>All Snipers</option><option value='camv'>All CAM V</option><option value='recon'>All Recons</option></select><select aria-label='Camera Health unit filter' value={filter} onChange={event=>setFilter(event.target.value)}><option value='field'>All Field camera units</option><option value='field-unknown'>Field units unverified</option><option value='operational'>Field units online / offline</option><option value='all'>Provider unit groups / review</option><option value='provider-online'>Provider groups online</option><option value='provider-offline'>Provider groups offline</option><option value='offline'>Field units offline</option><option value='unknown'>Provider health / placement review</option><option value='online'>Field units online</option><option value='mixed'>Mixed provider status</option><option value='service'>Service reachable</option><option value='service-failed'>Service check failed</option><option value='placement'>Location review ({overview.scopes.unknown})</option><option value='shop'>Shop / ROOT ({overview.scopes.shop})</option><option value='inactive'>Inactive ({overview.scopes.inactive})</option>{overview.unlinked>0&&<option value='unlinked'>Unlinked resources ({overview.unlinked})</option>}</select><span>{productFilter?products.length:groups.length} shown</span></div>
    <details className='camera-overview-freshness'><summary>About saved health checks</summary><p>The 20-minute window allows for the {Math.round(CAMERA_AUTO_REFRESH_MS/60000)}-minute saved-data refresh and timing jitter; it is a presentation threshold for recent observations, not an expected heartbeat. Reconeyez detector events use a separate six-hour window. Older provider states retain their last reported status and age. Silence does not establish an outage. Refresh reads saved observations; it does not run a test.</p></details>
    {productFilter&&<div className='camera-overview-grid' aria-label='Field Product-ID camera units'>{products.map(product=><article key={product.productId} className='camera-overview-card'><strong>{product.unitNumber}</strong><small>Product {product.productId}</small><b style={{color:statusColor(product.status==='unverified'?'unknown':product.status)}}>{product.status==='unverified'?'Health unverified':product.status==='online'?'Online':'Offline'}</b><p>{product.customer} · {product.site||'Site not linked'}</p><p>{product.reason}</p>{product.linked?.unitId&&<a href={'#fleet-dashboard?unit='+encodeURIComponent(product.linked.unitId)}>Fleet Dashboard</a>}</article>)}</div>}
    {!productFilter&&<p>Provider unit groups below are separate from the reviewed Field Product-ID totals. Use the Field buttons above to inspect that exact inventory.</p>}
    {!productFilter&&<div className='camera-overview-grid' aria-label='Camera Health unit cards'>{groups.map(group=><article key={group.key} className='camera-overview-card'><button type='button' className='camera-card-main' aria-label={'Open '+group.name+' unit details'} onClick={()=>open(group)}><div><strong>{group.name}</strong><span className={'camera-status-pill camera-status-'+cameraUnitDisplayState(group)} style={{color:statusColor(cameraUnitDisplayState(group))}}>{cameraUnitStatusLabel(group)}</span></div>{group.scope==='unknown'&&<p className='placement-warning'>LOCATION REVIEW · Field or shop not verified</p>}<p>{group.scope==='unknown'?'Saved site: ':''}{group.site||'Site not linked'}</p>{!sniperShopGroup(group)&&!['online','offline'].includes(cameraUnitDisplayState(group)||'')&&<p className='placement-warning'>{group.reviewReason}</p>}<small>{resourceBreakdown(group.rows)}</small>{group.unitIdentity&&<small>Verified equipment: {group.unitIdentity.unitNumber}</small>}{!group.linkedIdentity&&<small>Unit identity missing or conflicting; excluded from unit totals.</small>}{group.identityConflict&&<p className='placement-warning'>{group.identityConflict} Raw provider observations remain available in details.</p>}{!sniperShopGroup(group)&&<><small>{cameraEvidenceLabel(group.observation?.cameraState||group.cameraState)}</small>{group.online+group.offline+group.unknown>0&&<small>{group.online} camera/detector records online · {group.offline} offline · {group.unknown} unverified</small>}<small>{serviceEvidenceLabel(group.serviceState)}</small><small>{group.lastObservedLabel}: {cameraTime(group.lastObservedAt,now)} · {groupObservationAge(group,now)}</small></>}<b className='camera-card-link'>View unit details →</b></button><CameraCardActions group={group} now={now} onDetails={()=>open(group)} canEditPlacement={canEditPlacement} canEditConnection={canEditConnection}/></article>)}</div>}
    {!(productFilter?products.length:groups.length)&&<p className='field-map-empty'>No unit groups match this view.</p>}
    {selected&&<dialog ref={dialog} className='camera-overview-detail' aria-label='Camera Health unit details' onCancel={event=>{event.preventDefault();close();}}><div className='camera-detail-top'><div><small>UNIT DETAILS</small><h3>{selected.name}</h3><p>{selected.site||'Site not linked'}</p></div><button className='secondary' onClick={close}>Back to units</button></div><UnitEvidenceDetails classification={selected}/><ReconProviderAreaDetails identity={selected.unitIdentity} rows={selected.rows} now={now}/><p>{resourceBreakdown(selected.rows)}</p>{canReviewIdentity&&selected.rows.some(row=>!row.trackerOnly)&&<OwnerIdentityReview key={selected.name} unitKey={selected.name} onChanged={onIdentityChanged}/>}
      {powerReadEnabled&&inventoryUnit&&<HeliosPowerDetails key={inventoryUnit.unitNumber} unitNumber={inventoryUnit.unitNumber}/>}
      {inventoryUnit&&<MhelpUnitRefresh key={inventoryUnit.id} unit={inventoryUnit} onUpdated={()=>onIdentityChanged?.()}/>}
      <UnitDiagnosticReport key={selected.key} unit={fieldUnit||{id:selected.key,unitNumber:selected.name}} rows={selected.rows} now={now} trusted={health.evidenceVersion===2} refreshedAt={health.refreshedAt} identity={fieldUnit?'matched':mappingAmbiguous?'ambiguous':'missing'}/>
    {fieldUnit&&<WatchfulStatusCard now={now} unitId={fieldUnit.id}/>}
      <CameraResourceObservations rows={selected.rows} now={now} fieldRecorderObservation={selected.fieldRecorderVerified?selected.observation:undefined} trusted={health.evidenceVersion===2}/>
      {fieldUnit&&<p>Field record: {fieldUnit.unitNumber}. Customer and site stay with the saved equipment record.</p>}
      {!fieldUnit&&<p>No unique current field record is linked to this Camera Health unit. Select the correct unit in Fleet Dashboard before creating its ticket; customer and site will not be guessed.</p>}
      {createTicket&&fieldUnit&&<section className='camera-detail-ticket'><h4>Create a ticket for this unit</h4><p>Field record: {fieldUnit.unitNumber}. Customer and site are verified again in the ticket draft.</p><select aria-label='Unit detail ticket type' value={ticketType} onChange={event=>setTicketType(event.target.value as typeof ticketType)}><option value='SERVICE'>Service / repair</option><option value='PICKUP'>Pick up</option><option value='DELIVERY'>Install / Delivery</option><option value='SWAP'>Swap out</option></select><button onClick={()=>{const id=fieldUnit.id;close();createTicket(ticketType,id);}}>Create ticket</button></section>}
    </dialog>}
  </div>;
}
