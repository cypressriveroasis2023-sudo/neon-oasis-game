// Deliberate source-level commissioning switch. OFF until the independently reviewed
// read-only endpoint is deployed and approved for authenticated Owner use.
// No URL, browser-storage or client toggles; never an issuance enable flag.
import {readParentAccessToken} from './cosPowerAlarms';
import {requestPoTrackerFacts,type PoTrackerRead} from './poTrackerPreflightTransport';
export const PO_TRACKER_PREFLIGHT_COMMISSIONED:boolean=false;
export function readPoTrackerPreflight(owner:boolean,signal?:AbortSignal):Promise<PoTrackerRead>{
 return requestPoTrackerFacts({commissioned:PO_TRACKER_PREFLIGHT_COMMISSIONED,owner,
   readToken:readParentAccessToken,fetcher:fetch,signal});
}
