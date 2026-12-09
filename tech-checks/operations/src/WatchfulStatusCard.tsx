import {watchfulCardStatus,type WatchfulLiveReading} from './watchfulCardStatus';

const clock = new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
export default function WatchfulStatusCard({reading,now=Date.now()}:{reading?:WatchfulLiveReading;now?:number}) {
  const view=watchfulCardStatus(reading,now);
  return <section className='cos-watchful-evidence' aria-label='Watchful live status'>
    <header><h3>Watchful live status</h3><span className={'cos-watchful-badge cos-watchful-'+view.state}>{view.label}</span></header>
    <p>{view.detail}</p>
    {view.checkedAt&&<small>Live test: <time dateTime={view.checkedAt}>{clock.format(new Date(view.checkedAt))}</time></small>}
  </section>;
}
