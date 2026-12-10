import type {CardNotice} from './valarmPreview';
import {watchfulCardStatus,type WatchfulLiveReading} from './watchfulCardStatus';

declare global { interface Window { __cosValarmPreview?: Record<string,CardNotice[]> } }

const clock = new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
export default function WatchfulStatusCard({reading,now=Date.now(),unitId}:{reading?:WatchfulLiveReading;now?:number;unitId?:string}) {
  const view=watchfulCardStatus(reading,now);
  const notices=import.meta.env.DEV&&unitId?window.__cosValarmPreview?.[unitId]??[]:[];
  return <section className='cos-watchful-evidence' aria-label='Watchful live status'>
    <header className='cos-watchful-heading'>
      <span className='cos-watchful-mark' aria-hidden='true'><svg viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round'><path d='M3 12h5l2.5-5 3.2 10 2.6-5H21'/></svg></span>
      <div><span className='cos-watchful-kicker'>Monitoring</span><h3>Watchful Health</h3></div>
    </header>
    <div className='cos-watchful-live'>
      <div className='cos-watchful-line'><strong>Live video</strong><span className={'cos-watchful-badge cos-watchful-'+view.state}>{view.label}</span></div>
      <p>{view.detail}</p>
      {view.checkedAt&&<small>Live test: <time dateTime={view.checkedAt}>{clock.format(new Date(view.checkedAt))}</time></small>}
    </div>
    {import.meta.env.DEV&&!!notices.length&&<div className='cos-watchful-mail-preview' aria-label='vAlarm email preview'>
      <div className='cos-watchful-line'><h4>Last vAlarm alerts</h4><span className='cos-watchful-preview-tag'>Preview</span></div>
      <ul className='cos-watchful-alerts'>
        {notices.map(notice=><li key={notice.label} className={'cos-watchful-alert cos-watchful-alert-'+notice.state}>
          <span className='cos-watchful-alert-dot' aria-hidden='true'/>
          <div><strong>{notice.label}</strong><time dateTime={new Date(notice.occurredAt).toISOString()}>{clock.format(new Date(notice.occurredAt))}</time></div>
          <span className='cos-watchful-alert-status'>{notice.state==='recovered'?'Recovery reported':'Failure reported'}</span>
        </li>)}
      </ul>
      <small>Alerts don’t verify live video or change Fleet status.</small>
    </div>}
  </section>;
}
