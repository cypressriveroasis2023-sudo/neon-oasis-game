// Multiple holiday campaigns may legitimately repeat the same unit/site link.
// Accept only a unique confirmed project across every non-removed membership.
export function confirmedProject(links:any[],sites:any[]):string|null {
  const active=links.filter(l=>String(l.send_status??"").toLowerCase()!=="removed");
  if(!active.length)return null;
  const projects=new Set<string>();
  for(const l of active){
    if(!l.holiday_label||!l.site_label)return null;
    const rows=sites.filter(s=>s.holiday_label===l.holiday_label&&s.site_label===l.site_label);
    if(rows.length!==1||rows[0].confirmed!==true||!rows[0].watchful_project_id)return null;
    projects.add(String(rows[0].watchful_project_id));
  }
  return projects.size===1?[...projects][0]:null;
}
export async function linkedProject(db:any,unit:string):Promise<string|null>{
  const links=await db.from("holiday_site_units").select("holiday_label,site_label,send_status").eq("unit_key",unit).limit(100);
  if(links.error||!Array.isArray(links.data)||links.data.length>=100)return null;
  const labels=[...new Set<string>(links.data.filter((x:any)=>String(x.send_status??"").toLowerCase()!=="removed").map((x:any)=>String(x.holiday_label)))];
  if(!labels.length||labels.length>20)return null;
  const all=await db.from("holiday_watchful_sites").select("holiday_label,site_label,watchful_project_id,confirmed").in("holiday_label",labels).limit(1000);
  if(all.error||!Array.isArray(all.data)||all.data.length>=1000)return null;
  return confirmedProject(links.data,all.data);
}
