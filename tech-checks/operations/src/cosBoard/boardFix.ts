// @ts-nocheck
/* The Fix list (James, 3 Dec 2026): "i would like to know exactly the issues we need to fix when it comes up on COS,
   and i should be able to fix it and press continue somewhere and it should update and fix."

   One card per thing a person has to do. Each card says what is wrong, where to fix it, the exact steps, and what
   Continue will do. Built only from what the board already knows (its units, the punch list, VCC changes, router
   swaps) plus the mHelp name holds the server sends. Pure: it reads, it decides nothing on its own, it sends nothing.

   Continue kinds:
     apply_vcc  - VCC is right about its own cameras: re-read VCC; if it is still different, COS takes VCC's answer.
     apply_swap - COS moves the unit's router link to the new router InHand has online.
     release    - mHelp's "name changed" hold: COS releases it for this exact name, then re-checks.
     recheck    - the fix is made somewhere else (mHelp, VCC, at the unit): COS reads everything again now and
                  checks this one card. */

export const VCC_URL = "https://www.vigilantcontrolcenter.com/login";
export const INHAND_URL = "https://iot.inhandnetworks.com/device/list";

/* James, 4 Dec: mHelp site names can carry a note between stars ("AT&T: Presidio Square Blvd *Need extension
   Ladder for sniper 325*"). The card names the site without it and shows the note on its own line, so it is not lost. */
export function splitSite(site){
  const raw = String(site||""), notes = [];
  const clean = raw.replace(/\*([^*]*)\*/g, (_, n) => { if(n.trim()) notes.push(n.trim()); return " "; })
    .replace(/\s{2,}/g, " ").trim().replace(/[\s,;:\-]+$/, "");
  return {site: clean, note: notes.join(" · ")};
}
const siteName = s => splitSite(s).site;
const siteNote = (...ss) => ss.map(s=>splitSite(s).note).filter(Boolean).filter((n,i,a)=>a.indexOf(n)===i).join(" · ");

const pl = p => p==="field" ? "in the field" : "in the shop";
const placeWords = (place, site0) => { const site = siteName(site0); return place==="field" ? (site ? "at "+site : "in the field (no site named)") : "in the shop"; };
const feedName = v => v.u && v.u.s==="v" ? "VCC" : v.u && v.u.s==="r" ? "the Recon cloud" : "COS's own record";
const isAvigilon = v => v.u && v.u.s==="a";
const sevOf = (place, status) => place==="field" ? (status==="down" ? 0 : status==="unknown" ? 1 : 2) : 4;

/* recItems: the punch list's own items; vs: the board's units (by id in vmap); vcc, swaps, holds as the board holds them. */
export function fixItems({recItems = [], vmap = {}, vcc = null, swaps = null, holds = null}){
  const out = [];
  const byKey = Object.create(null);
  for(const v of Object.values(vmap)) if(v && v.k){
    const key = String(v.k).toUpperCase();
    byKey[key] = key in byKey ? null : v;
  }
  const unitFor = key => key ? byKey[String(key).toUpperCase()] || null : null;

  for(const it of recItems){
    if(it.fixed) continue;
    const v = vmap[it.unit] || null, mhText = (it.text||[]).find(([a])=>/^mHelp/.test(a)), mh = mhText ? mhText[1] : "";
    if(it.sec==="place" && v){
      const mhPlace = v.mh && v.mh.rec ? v.mh.rec.place : (v.place==="field" ? "field" : "shop");
      const mhSite0 = v.mh && v.mh.rec ? v.mh.rec.cust : "", mhSite = siteName(mhSite0);
      const src = feedName(v);
      const steps = isAvigilon(v)
        ? ["Check where "+it.name+" really is.", "If mHelp is right, wait for COS to catch up or recheck now.", "If it is wrong, correct the job in mHelp first."]
        : v.u.s==="v"
        ? ["Open VCC and find "+it.name+"'s cameras.", mhPlace==="field" ? "Move them out of root to the site mHelp names: "+(mhSite||"(mHelp names no site)")+"." : "Move them back under root, because mHelp has the unit in the shop.", "If mHelp is the one that's wrong, fix mHelp instead."]
        : ["Open the Recon cloud and move "+it.name+" to match mHelp: "+placeWords(mhPlace, mhSite)+".", "If mHelp is the one that's wrong, fix mHelp instead."];
      out.push({id:"fix:"+it.id, src:it.id, kind:"place", unit:v.id, name:it.name, sev:sevOf(mhPlace, v.status),
        what:"mHelp has it "+placeWords(mhPlace, mhSite)+". "+src+" has it "+placeWords(v.feedPlace||v.place, v.feedSite||v.site)+".",
        note:siteNote(mhSite0, v.feedSite||v.site),
        where: v.u.s==="v" ? {label:"VCC", href:VCC_URL} : v.u.s==="r" ? {label:"Recon cloud"} : {label:"mHelp"},
        steps, cont:{type:"recheck"}});
    } else if(it.sec==="noip" && v){
      out.push({id:"fix:"+it.id, src:it.id, kind:"noip", unit:v.id, name:it.name, sev:1,
        what:"COS has no IP address for "+it.name+", so it has never been checked.",
        where:{label:"This unit's card in COS", card:true},
        steps:["Verify the router IP in InHand for this exact unit.", "Open Fix record and choose Correct IP. Save the verified address, then recheck."],
        cont:{type:"recheck"}});
    } else if(it.sec==="bdField" && v){
      out.push({id:"fix:"+it.id, src:it.id, kind:"not_in_mhelp", unit:v.id, name:it.name, sev:2,
        what:it.name+" has no verified mHelp A# link and is not counted."+(v.identityHold ? " "+v.identityHold : ""),
        where:{label:"Exact Product ID in mHelp and COS"},
        steps:["Ask the Owner to verify the unit's exact A# in mHelp and link it in COS.", "Do not rename or reassign an asset to make a name match."],
        cont:{type:"recheck"}});
    } else if(it.sec==="mhField"){
      const duplicate=it.id.startsWith("mh-hold~");
      out.push({id:"fix:"+it.id, src:it.id, kind:"no_feed", unit:it.unit, name:it.name, sev:1,
        what:duplicate ? "mHelp has conflicting equipment rows for "+it.name+". They are not pinned or assigned camera health."
          : "mHelp has "+it.name+" "+(mh ? "("+mh+")" : "in the field")+", but COS has no verified camera link for its exact A#.",
        where:{label:"Exact Product ID in mHelp and COS"},
        steps:duplicate
          ? ["Ask the Owner to confirm the correct mHelp record."]
          : ["Ask the Owner to verify the unit's exact A# in mHelp and link its camera record in COS.", "Do not rename or reassign an asset to make a name match."],
        cont:{type:"recheck"}});
    } else if(it.sec==="name" && v){
      out.push({id:"fix:"+it.id, src:it.id, kind:"name", unit:v.id, name:it.name, sev:3,
        what:"The names differ: "+(mh || "mHelp")+" in mHelp, "+(v.feedName||v.name)+" in "+feedName(v)+".",
        where:{label:"mHelp or "+feedName(v)},
        steps:["Decide which name is right.", "Change the other system so both use exactly the same name."],
        cont:{type:"recheck"}});
    }
  }

  /* Field units down, with camera issues, or with no fresh reading. Fixed at the unit; Continue checks again now. */
  for(const v of Object.values(vmap)){
    if(!v || v.mhOnly || v.place!=="field" || !v.counted && v.counted!==undefined) continue;
    if(!["down","issues","unknown"].includes(v.status)) continue;
    const word = v.status==="down" ? "is down" : v.status==="issues" ? "has a camera off" : "has no fresh reading";
    out.push({id:"fix:cam~"+v.id, src:"cam~"+v.id, kind:"camera_"+v.status, unit:v.id, name:v.name, sev:v.status==="down" ? 0 : v.status==="unknown" ? 1 : 2,
      what:v.name+" "+word+(siteName(v.site) ? " at "+siteName(v.site) : "")+"."+(v.why ? " "+v.why : ""),
      note:siteNote(v.site),
      where:{label:"Unit card", card:true},
      steps: v.status==="unknown"
        ? isAvigilon(v) && !v.ip ? ["Verify the router IP in InHand. In Fix record, choose Correct IP."]
          : ["Check the last reading and confirm the unit is linked to the correct camera record. A missing reading does not confirm an outage."]
        : v.status==="issues" ? ["Check power and cabling on the affected cameras. The unit is reachable."]
          : ["Check site power and the router connection, then check the cameras."],
      cont:{type:"recheck"}});
  }

  for(const it of (vcc && vcc.items) || []){
    const unit = it.toUnit || it.fromUnit || "", uv = unitFor(unit);
    const name = it.vccName || it.cosName || it.serial || "Camera";
    const what = it.kind==="gone" ? "VCC no longer lists "+name+(it.fromUnit ? " ("+it.fromUnit+")" : "")+". COS still has it."
      : it.kind==="new" ? "VCC has a camera COS has never recorded: "+name+"."
      : it.rename ? "VCC numbers "+name+" differently from COS."
      : "VCC has "+name+" on "+(it.toUnit||"another unit")+"; COS still has it on "+(it.fromUnit||"the old unit")+".";
    const steps = !it.canApply
      ? [it.why||"Check the unit name and camera number in VCC.", "Correct the record in VCC and recheck before applying a change."]
      : it.kind==="gone"
      ? ["Confirm the removal in VCC. If it was intentional, turn off this record in COS.", "If the camera belongs in VCC, restore it there first and refresh the board."]
      : ["Verify the camera and unit in VCC before updating COS."];
    out.push({id:"fix:vcc:"+it.key, src:it.key, kind:"vcc_"+it.kind, unit:uv ? uv.id : null, name, sev:3, what,
      where:{label:"VCC", href:VCC_URL}, change:it,
      steps, cont:{type:"apply_vcc", key:it.key}});
  }

  for(const s of swaps || []){
    const uv = unitFor(s.unit);
    out.push({id:"fix:swap:"+s.key, src:s.key, kind:"router_swap", unit:uv ? uv.id : null, name:s.unit||"Router", sev:2,
      what:(s.unit||"This unit")+" is still linked to its old router, which is offline. InHand has a newer router named for it online.",
      where:{label:"InHand", href:INHAND_URL},
      steps:["Verify the replacement in InHand before linking "+(s.newName || "the new router")+(s.newSerial ? " ("+s.newSerial+")" : "")+" in COS.", "Its router reading shows after the next InHand pull, within 30 minutes."],
      cont:{type:"apply_swap", key:s.key}});
  }

  for(const h of holds || []){
    if(!h || !h.productId) continue;
    const uv = byProduct(vmap, h.productId), field = h.placement==="FIELD";
    const checks = /sniper|cam\s*-?v/i.test(h.unitNumber+" "+(h.category||""));
    out.push({id:"fix:hold:"+h.productId, src:"hold:"+h.productId, kind:"mhelp_hold", unit:uv ? uv.id : null, name:h.unitNumber, sev: field ? (checks ? 0 : 3) : 4,
      what:"mHelp's name for A# "+h.productId+" changed, so COS holds it as unconfirmed"+(checks && field ? " and does not check its cameras." : ".")
        +" It is "+(field ? "in the field"+(h.customer ? " at "+h.customer : "") : "in the shop")+".",
      where:{label:"mHelp, then here"},
      steps:["In mHelp, open A# "+h.productId+" and check the name is right: \""+h.unitNumber+"\".", "If the name is wrong, fix it in mHelp first and come back after 15 minutes.", "Release the hold only if the name and A# match."],
      cont:{type:"release", productId:h.productId, unitNumber:h.unitNumber}});
  }

  return out.sort((a,b)=>a.sev-b.sev || String(a.name).localeCompare(String(b.name), undefined, {numeric:true}));
}

/* After a Continue: is the same card still there? Cards are matched by id, so a different problem on the same unit
   is a new card, not this one. */
export function stillThere(items, id){ return items.find(i=>i.id===id) || null; }

/** A tracker row or detector can share a card only with its single exact product. */
export function byProduct(vmap, id){
  if(!id) return null;
  const hits=Object.values(vmap).filter(v=>String(v?.u?.pid || "")===String(id));
  return hits.length===1 ? hits[0] : null;
}

/** One row per task. Keep distinct repairs for the same unit, e.g. an outage and a record change.
    Merge specific detector, missing-IP or tracker guidance with a matching generic check. */
export function punchTasks(fixes, vmap, trackers=[], recons=[]){
  const tasks=fixes.map(it=>({...it}));
  for(const u of recons){
    const unit=byProduct(vmap,u.productId)?.id;
    const expected=u.status==="offline"?"camera_down":"camera_unknown";
    const match=unit && tasks.find(t=>t.unit===unit && t.kind===expected && !t.recon);
    if(match) match.recon=u;
    else tasks.push({id:"recon:"+u.productId,unit,name:u.unitNumber,kind:"recon",recon:u,sev:u.status==="offline"?0:1});
  }
  for(const u of trackers){
    if(u.need==="already_linked") continue;
    const unit=byProduct(vmap,u.productId)?.id;
    const match=unit && tasks.find(t=>t.unit===unit && t.kind==="camera_unknown" && !t.recon);
    if(match) match.tracker=u;
    else tasks.push({id:"tracker:"+u.productId,unit,name:u.unitNumber,kind:"tracker",tracker:u,sev:1});
  }
  const noIp=new Set(tasks.filter(t=>t.kind==="noip" && t.unit).map(t=>t.unit));
  const visible=tasks.filter(t=>!(t.kind==="camera_unknown" && noIp.has(t.unit) && !t.tracker && !t.recon));
  for(const t of visible){
    t.group=t.recon ? "recon" : t.tracker ? "tracker" : t.kind.startsWith("camera_") ? "camera" : "record";
    t.down=t.kind==="camera_down" || (t.kind==="recon" && t.recon.status==="offline");
  }
  return visible.sort((a,b)=>Number(b.down)-Number(a.down) || a.sev-b.sev || String(a.name).localeCompare(String(b.name),undefined,{numeric:true}));
}

/** Never convert a read-only recheck into a record update if eligibility changes during the wait. */
export function punchAction(it){
  switch(it.cont?.type){
    case "release": return "Release name hold";
    case "apply_swap": return "Link new router";
    case "apply_vcc":
      if(!it.change?.canApply) return "Recheck VCC";
      if(it.change.rename) return "Use VCC’s name";
      return ({gone:"Turn off in COS",new:"Add to COS",moved:"Move in COS"})[it.change.kind] || "Match VCC";
    default: return "Recheck";
  }
}
