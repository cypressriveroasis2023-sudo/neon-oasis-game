// This presentation model accepts only evidence of a Watchful live-stream test.
// Last-event and health-badge data must not be passed as a live-video result.
type FeedResult = 'video_verified' | 'unreachable' | 'unknown';
export type WatchfulLiveReading = {checkedAt:string; expectedFeeds:number; feeds:readonly {id:string; result:FeedResult}[]};
const MAX_AGE = 20 * 60 * 1000;

export function watchfulCardStatus(reading:WatchfulLiveReading|undefined, now:number) {
  if (!reading) return {state:'unknown', label:'Not verified', detail:'No verified Watchful live test is available for this unit.', checkedAt:null} as const;
  const time = Date.parse(reading.checkedAt);
  const {expectedFeeds,feeds}=reading;
  if (!(Number.isFinite(time)&&Number.isFinite(now)&&time<=now&&Number.isInteger(expectedFeeds)&&expectedFeeds>0&&feeds.length<=expectedFeeds&&feeds.every(feed=>Boolean(feed.id.trim())&&['video_verified','unreachable','unknown'].includes(feed.result))&&new Set(feeds.map(feed=>feed.id)).size===feeds.length))
    return {state:'unknown', label:'Not verified', detail:'The Watchful check could not be verified.', checkedAt:null} as const;
  if (now-time>MAX_AGE) return {state:'unknown', label:'Not verified', detail:'The last live test is older than 20 minutes.', checkedAt:reading.checkedAt} as const;
  const live=feeds.filter(feed=>feed.result==='video_verified').length;
  const unreachable=feeds.filter(feed=>feed.result==='unreachable').length;
  if (live===expectedFeeds) return {state:'online', label:'Live video verified', detail:`${live} of ${expectedFeeds} feeds played live video.`, checkedAt:reading.checkedAt} as const;
  if (unreachable===expectedFeeds) return {state:'offline', label:'Unreachable', detail:'Watchful could not open live video on any expected feed.', checkedAt:reading.checkedAt} as const;
  const unknown=expectedFeeds-live-unreachable;
  if (live>0||unreachable>0) return {state:'partial', label:live>0?`${live} of ${expectedFeeds} live`:'Partial check', detail:[live&&`${live} live`,unreachable&&`${unreachable} unreachable`,unknown&&`${unknown} not verified`].filter(Boolean).join(' · '),checkedAt:reading.checkedAt} as const;
  return {state:'unknown', label:'Not verified', detail:'No feed returned a conclusive live result.', checkedAt:reading.checkedAt} as const;
}
