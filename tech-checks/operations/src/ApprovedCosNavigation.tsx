import './approvedFleetUnit.css';
import {approvedSelectedArea,approvedPrimaryAreas,approvedPowerArea,approvedVisionArea,type ApprovedIcon} from './approvedCosNavigation';

export function ApprovedCosIcon({name}:{name:ApprovedIcon}) {
  const paths:Record<ApprovedIcon,string>={
    fleet:'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2V5z M9 3v16 M15 5v16',
    boards:'M3 4h18v16H3z M3 9h18 M9 9v11 M15 9v11',
    checks:'M9 4H5v17h14V4h-4 M9 2h6v5H9z M8 13l3 3 5-6',
    team:'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2 M9 3a4 4 0 110 8 4 4 0 010-8 M20 21v-2a4 4 0 00-3-3.87 M16 3.13a4 4 0 010 7.75',
    more:'M4 6h16 M4 12h16 M4 18h16',
    power:'M13 2L4 14h7l-1 8 10-13h-7z',
    vision:'M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z M12 9a3 3 0 100 6 3 3 0 000-6z',
  };
  return <svg viewBox='0 0 24 24' aria-hidden='true' focusable='false' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round'><path d={paths[name]}/></svg>;
}

/** Presentation only; App keeps the existing IT/Service eligibility gates. A session that may not open an
 * area does not get its button (James, 23 Dec 2026: the same COS on a tech's phone, minus the owner's own
 * screens). Left out, canOpen offers every area, so the owner's bar is what it was. */
export default function ApprovedCosNavigation({active,navigate,mobile=false,powerAvailable=false,canOpen,onVision}:{active:string;navigate:(workspace:string)=>void;mobile?:boolean;powerAvailable?:boolean;canOpen?:(workspace:string)=>boolean;onVision?:()=>void}) {
  // Phone bar: Victron Power gets its own button after Tech Check (James, 6 Dec 2026: "I want to see my Victron tab
  // somewhere on my phone app. I have to hunt it currently."). Only for someone who may read Victron.
  const power=mobile&&powerAvailable;
  const lit=power&&active==='Victron VRM'?'Victron VRM':approvedSelectedArea(active,!mobile);
  const areas=approvedPrimaryAreas.filter(area=>(!mobile||area.workspace!=='Operations')&&(!canOpen||canOpen(area.workspace))) as readonly {workspace:string;label:string;icon:ApprovedIcon}[];
  const shown=power?[...areas.slice(0,3),approvedPowerArea,...areas.slice(3)]:areas;
  return <>
    {onVision&&<button
      type='button' key={approvedVisionArea.workspace} className='cos-approved-vision'
      onClick={onVision}
    ><ApprovedCosIcon name={approvedVisionArea.icon}/><span>{approvedVisionArea.label}</span></button>}
    {shown.map(area=><button
    type='button' key={area.workspace}
    className={lit===area.workspace?'cos-approved-selected':''}
    aria-current={lit===area.workspace?'page':undefined}
    onClick={()=>navigate(area.workspace)}
  ><ApprovedCosIcon name={area.icon}/><span>{area.label}</span></button>)}</>;
}
