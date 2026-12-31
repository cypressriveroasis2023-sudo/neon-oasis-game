// Exact short mHelp format used by authorized scheduling workflow; NOT a free-text NLP parser.
// Nonstandard/HTML/ambiguous descriptions remain HOLD. This never establishes independent GO,
// IT release, address/contact permission, asset disposition or history/attachment evidence.
export type CanonicalDescription={scope:string;address:string;contact:{name:string;phone:string};steps:string[];hold:boolean};
const safe=(s:string,max:number)=>s.length>0&&s.length<=max&&!/[<>\u0000-\u001f\u007f]/.test(s)&&!/\b(?:password|passcode|gate code|lockbox|combo|secret|api.key|access token|credential)\b/i.test(s);
export function extractCanonicalTicketDescription(raw:unknown):CanonicalDescription|null{
 if(typeof raw!=='string'||raw.length>3000)return null;
 const lines=raw.replace(/\r\n/g,'\n').split('\n').map(x=>x.trim()).filter(Boolean);
 if(lines.length<5||lines.length>12)return null;
 const [scope,address,contact,stamp,...rest]=lines;
 if(!safe(scope,420)||!safe(address,180)||!/^\d{1,7}\s+.+,\s*[A-Za-z .'-]+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?$/.test(address)||!/^Ops notes:\s*[A-Z]{2,5}\s*-\s*\d{1,2}-\d{1,2}-\d{2,4}\.?$/i.test(stamp))return null;
 const c=contact.match(/^([^:]{1,80}):\s*((?:\+1[ -]?)?\(?[2-9]\d{2}\)?[ -]?[2-9]\d{2}[ -]?\d{4})\.?$/);if(!c||!safe(c[1],80))return null;
 let hold=false;if(/^HOLD\s*-\s*\S/i.test(rest[0]||'')){if(!safe(rest.shift()!,300))return null;hold=true;}
 if(rest[0]==='After Ops release:') {if(!hold)return null;rest.shift();}
 if(rest.length<1||rest.length>7)return null;
 const steps:string[]=[];for(let i=0;i<rest.length;i++){const m=rest[i].match(/^([1-7])\.\s+(.+)$/);if(!m||Number(m[1])!==i+1||!safe(m[2],300))return null;steps.push(m[2]);}
 return {scope,address,contact:{name:c[1].trim(),phone:c[2]},steps,hold};
}

/** Assemble steps with independently verified current delivery context. The scheduling workflow need
 * not retype steps. A written HOLD can never be cleared by the extracted description. */
export function bindCanonicalDescription<T extends {scope:string;address:string;contact:{name:string;phone:string}|null;reviewedSteps:string[];ticketHold?:boolean}>(job:T,description:CanonicalDescription|null):T|null{
 if(!description||!job.contact||job.scope.trim()!==description.scope||job.address.trim()!==description.address||job.contact.name.trim()!==description.contact.name||job.contact.phone.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'')!==description.contact.phone.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,''))return null;
 return {...job,reviewedSteps:[...description.steps],ticketHold:job.ticketHold===true||description.hold};
}
