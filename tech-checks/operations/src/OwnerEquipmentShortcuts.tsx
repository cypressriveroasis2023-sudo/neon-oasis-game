import {AreaIcon} from './VisionAreas';
import './ownerEquipmentShortcuts.css';

const equipmentShortcuts = [
  {workspace:'Camera Health', label:'Camera Health', icon:'camera'},
  {workspace:'InHand Routers', label:'InHand Routers', icon:'router'},
  {workspace:'Victron VRM', label:'Victron Power', icon:'power'},
  {workspace:'Unit Tracker', label:'2027 Unit Tracker', icon:'units'},
] as const;

export function OwnerEquipmentShortcuts({active,navigate,trackerAvailable,powerAvailable}:{active:string;navigate:(workspace:string)=>void;trackerAvailable:boolean;powerAvailable:boolean}) {
  return <nav className='operations-area-nav cos-owner-equipment-shortcuts' aria-label='Equipment shortcuts'>
    {equipmentShortcuts.filter(({workspace})=>(workspace!=='Unit Tracker'||trackerAvailable)&&(workspace!=='Victron VRM'||powerAvailable)).map(({workspace,label,icon})=><button
      type='button' key={workspace} className={active===workspace?'cos-approved-selected':''}
      aria-current={active===workspace?'page':undefined} onClick={()=>navigate(workspace)}
    ><AreaIcon name={icon}/><span>{label}</span></button>)}
  </nav>;
}
