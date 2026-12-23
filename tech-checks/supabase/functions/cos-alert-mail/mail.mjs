export const IT = 'IT@camerasonsite.com';
const display = value => String(value || '').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
const norm = value => display(value).toLowerCase().replace(/[^a-z0-9]/g,'');
export const day = value => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date(value));
const date = value => new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'long',day:'numeric',year:'numeric'}).format(new Date(value));
export function valid(address) {
  return typeof address==='string' && address.length<=254 && !address.includes('..') &&
    /^[a-z0-9_%+'-]+(?:\.[a-z0-9_%+'-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(address) && !address.endsWith('\n') && !/@camerasonsite\.com$/i.test(address);
}
export async function digest(...parts) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(parts)));
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
export async function match(d,items) {
  const hits=items.filter(x=>x.productId===d.product);
  const item=hits[0];
  if(hits.length!==1 || !item.customerId || item.customer!==d.customer || item.label!==d.unit_label ||
    !norm(item.street) || !norm(item.zip) || !norm(d.site).startsWith(norm(item.street)) || !norm(d.site).endsWith(norm(item.zip))) return null;
  const assignment=await digest(d.product,item.customerId,norm(item.street),norm(item.city),norm(item.zip));
  const incident=await digest(assignment,d.incident);
  const restricted=/^\s*AT\s*&\s*T\b/i.test(item.customer);
  const addresses=restricted?[d.att]:item.emails;
  const to=[...new Set(addresses.filter(valid).map(x=>x.toLowerCase()))].sort();
  return {assignment,incident,restricted,to,ticket:!!item.openTicket,unit:display(item.label),site:display(d.site),
    product:d.product,customer:display(item.customer).split(/\s*\*/)[0],episode:d.incident,
    issue:['held_cap','held_ticket_unknown','waiting_ticket','held_ticket'].includes(d.warning)?d.warning:null,
    checked:d.checked,asOf:d.as_of,started:d.started};
}
export async function prepare(row,state,now) {
  const {last,revision,pending}=state;
  const keyholder=row.restricted?'':state.keyholder;
  const to=[...row.to], cc=[];
  if(keyholder && valid(keyholder) && !to.includes(keyholder)) (to.length?cc:to).push(keyholder);
  const sameDay=!!last && day(now)===day(last.finished_at);
  const subject=last?.subject || 'Camera offline | '+row.unit+' | '+row.site;
  const opening=last?'We’re following up on our email from '+date(last.finished_at)+'. '+row.unit+' at '+row.site+' is still offline.':
    'Our monitoring team found '+row.unit+' offline at '+row.site+' as of '+date(row.asOf)+'.';
  const check='If it’s safe to do so, please check whether the site has power and whether the unit’s power cord is still connected. Please let us know about any power outage or work near the unit. Leave the equipment closed and in place.';
  const service=row.ticket?'We have an open service ticket for this unit. Please reply with any updates or access instructions so we can coordinate the visit.':
    'If the unit is still offline, please reply to this email to approve a service call. Include the best site contact and any access instructions. We’ll confirm scheduling with you.';
  const body=['Hello,',opening+' We can’t verify live coverage from this unit right now.',check,service,
    'Thank you,\nCameras Onsite IT\n'+IT].join('\n\n');
  const envelope={from:IT,to,cc,subject,body};
  const previous=last?.id??null;
  const review=await digest(row.incident,revision,previous,keyholder,sameDay,row.issue,envelope);
  const hold=pending?'A send is pending or unconfirmed. Check IT Sent mail before retrying.':
    row.restricted&&!to.length?'The designated AT&T contact is missing.':
    row.issue==='held_cap'?'Several units went offline together. Check the outage before sending.':'';
  const warning=row.ticket?'Open service ticket. Check the existing call first.':
    row.issue==='waiting_ticket'||row.issue==='held_ticket'||row.issue==='held_ticket_unknown'?'Check mHelp for an existing service call before sending.':'';
  return {product:row.product,incident:row.incident,unit:row.unit,site:row.site,customer:row.customer,asOf:row.asOf,started:row.started,
    checked:row.checked,restricted:row.restricted,primary:row.to,keyholder,revision,previous,last:last?.finished_at??null,
    sameDay,review,hold,warning,envelope};
}
const b64 = s=>{
  const bytes=new TextEncoder().encode(s);
  let binary='';
  for(const v of bytes) binary+=String.fromCharCode(v);
  return btoa(binary);
};
function mimeSubject(value) {
  const words=[];let part='';
  for(const letter of display(value)) {
    if(b64(part+letter).length>60){words.push(part);part='';}
    part+=letter;
  }
  return [...words,part].map(s=>'=?UTF-8?B?'+b64(s)+'?=').join('\r\n ');
}
export function message(mail,id,last) {
  if(!mail.to.length || ![...mail.to,...mail.cc].every(valid)) throw new Error('Recipient required');
  const mid=key=>'<cos-alert-'+key+'@camerasonsite.com>';
  const lines=['From: Cameras Onsite IT <'+IT+'>','Reply-To: '+IT,'To: '+mail.to.join(', ')];
  if(mail.cc.length) lines.push('Cc: '+mail.cc.join(', '));
  lines.push('Subject: '+mimeSubject(mail.subject),'Message-ID: '+mid(id));
  if(last) lines.push('In-Reply-To: '+mid(last.id),'References: '+mid(last.id));
  lines.push('MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',
    b64(mail.body.replace(/\n/g,'\r\n')).match(/.{1,76}/g).join('\r\n'));
  return {raw:b64(lines.join('\r\n')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''),
    ...(last?{threadId:last.thread_id}:{})};
}
