// Scheduled entry. The token store and request allowance are the shared reviewed sources.
import {nativeMhelpTokens} from '../cos-operations-pages/mhelpTokenRuntime.ts';
import {MhelpReconnectRequiredError} from '../cos-operations-pages/mhelpTokenSession.ts';
import {createSchedule} from './index.ts';
const env=(name:string)=>Deno.env.get(name);
const tokens=nativeMhelpTokens(env);
Deno.serve(createSchedule({env,fetch,mhelpFetch:tokens.fetch,config:()=>tokens.getPartnerConfig(),reconnectRequired:cause=>cause instanceof MhelpReconnectRequiredError}));
