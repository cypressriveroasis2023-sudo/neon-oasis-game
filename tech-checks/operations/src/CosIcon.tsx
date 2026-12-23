import {COS_ICON_PATHS, type CosIconName} from './cosIcons';

/** One COS line icon on its glowing tile, the way the tech screens draw them. The colour comes from --tone on a parent. */
export default function CosIcon({name}: {name: CosIconName}) {
  return <span className="cos-ico" aria-hidden="true" data-ico={name}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"
      dangerouslySetInnerHTML={{__html: COS_ICON_PATHS[name]}}/>
  </span>;
}
