// Draft private SQL store, exercised only in isolated PostgreSQL fixtures.
// Not an installable production migration and not wired to any service route.
// A reviewed server integration must provide a restricted SQL executor, an
// independent job verifier and common writer/transport fencing before release.
import {newRun,type Claim,type OwnerProof,type Preview,type Run,type Store} from "./holiday-shop058-adapter.ts";
import {same} from "../cos-match-watchful/match.ts";
export const SHOP058_STORE_SQL=`
CREATE SCHEMA IF NOT EXISTS app_private;
CREATE TABLE app_private.holiday_shop058_release_draft (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO app_private.holiday_shop058_release_draft(singleton) VALUES(true);
CREATE TABLE app_private.holiday_shop058_runs_draft (
  run_id uuid PRIMARY KEY,
  preview jsonb NOT NULL,
  approval jsonb,
  state jsonb NOT NULL,
  revision bigint NOT NULL DEFAULT 0,
  lease uuid,
  CHECK(preview->'request'->>'runId'=run_id::text),
  CHECK(preview->'request'->>'product'='2300347'),
  CHECK(preview->'request'->>'unit'='SOLARSPOTTER 058'),
  CHECK(jsonb_array_length(preview->'prepared')=3),
  CHECK(state->>'phase' IN ('preview','queued','applying','active','restoring','restored','held','needs_attention'))
);
CREATE UNIQUE INDEX holiday_shop058_one_approved_draft
ON app_private.holiday_shop058_runs_draft ((true))
WHERE approval IS NOT NULL AND (state->>'phase') NOT IN ('restored','held');
REVOKE ALL ON app_private.holiday_shop058_release_draft,app_private.holiday_shop058_runs_draft FROM PUBLIC;
`;
type Sql={query(sql:string,parameters?:unknown[]):Promise<{rows:Record<string,any>[]}>};
const table="app_private.holiday_shop058_runs_draft";
const gate="app_private.holiday_shop058_release_draft";
const payload=(r:Run)=>{const {preview,approval,...state}=r;return state;};
const rowRun=(row:Record<string,any>):Run=>({...row.state,preview:row.preview,approval:row.approval});
const json=(obj:unknown)=>JSON.stringify(obj);
/** A verified common writer service must actively retire the previous
 * worker's token before issuing proof, and verify all device/calendar
 * requests have settled. A mere expired timer is never sufficient. */
export interface RecoveryVerifier{
  retireAndVerify(id:string,lease:string,revision:number):Promise<{
    runId:string;lease:string;revision:number;retired:boolean;quiescent:boolean;evidenceId:string
  }|null>;
}
export class SqlShop058Store implements Store{
  private sql:Sql;
  private jobReady:(id:string,end:number)=>Promise<boolean>;
  private recovery?:RecoveryVerifier;
  constructor(sql:Sql,jobReady:(id:string,end:number)=>Promise<boolean>,recovery?:RecoveryVerifier){this.sql=sql;this.jobReady=jobReady;this.recovery=recovery;}
  private async q(sql:string,parameters:unknown[]=[]){return (await this.sql.query(sql,parameters)).rows;}
  async insertPreview(p:Preview){
    await this.q(`INSERT INTO ${table}(run_id,preview,state) VALUES($1,$2::jsonb,$3::jsonb)`,
      [p.request.runId,json(p),json(payload(newRun(p)))]);
  }
  async load(id:string):Promise<Run|null>{
    const [row]=await this.q(`SELECT * FROM ${table} WHERE run_id=$1`,[id]);
    return row?rowRun(row):null;
  }
  async releaseEnabled(){const [r]=await this.q(`SELECT enabled FROM ${gate} WHERE singleton`);return r?.enabled===true;}
  async independentRestoreReady(id:string,end:number){return await this.jobReady(id,end)===true;}
  async approve(id:string,p:OwnerProof){
    const [r]=await this.q(`UPDATE ${table} SET approval=$2::jsonb,state=jsonb_set(state,'{phase}','"queued"'),
      revision=revision+1 WHERE run_id=$1 AND approval IS NULL AND lease IS NULL AND state->>'phase'='preview'
      AND preview->>'digest'=$3 AND EXISTS(SELECT 1 FROM ${gate} WHERE singleton AND enabled) RETURNING run_id`,
      [id,json(p),p.digest]);
    if(!r) throw Error("058 owner approval CAS refused");
  }
  async claim(id:string,phase:"apply"|"restore",now:number):Promise<Claim|null>{
    const lease=crypto.randomUUID();
    const [r]=await this.q(`UPDATE ${table} SET lease=$2,revision=revision+1 WHERE run_id=$1 AND lease IS NULL
      AND approval IS NOT NULL AND (
        ($3='apply' AND state->>'phase' IN ('queued','applying','active') AND EXISTS(SELECT 1 FROM ${gate} WHERE singleton AND enabled))
        OR ($3='restore' AND state->>'phase' IN ('applying','active','restoring','needs_attention','restored')))
      RETURNING *`,[id,lease,phase]);
    if(r) return {run:rowRun(r),lease,revision:Number(r.revision)};
    // Only the independently armed restore worker may recover an abandoned
    // lease, and only on a due/failed run. The default has no recovery verifier.
    if(phase!=="restore"||!this.recovery||!Number.isFinite(now)) return null;
    const [previous]=await this.q(`SELECT * FROM ${table} WHERE run_id=$1 AND lease IS NOT NULL
      AND approval IS NOT NULL AND state->>'phase' IN ('applying','active','restoring','needs_attention')`,[id]);
    if(!previous) return null;
    const run=rowRun(previous),priorLease=String(previous.lease),priorRevision=Number(previous.revision);
    if(now<run.preview.window.end&&!run.error||!await this.independentRestoreReady(id,run.preview.window.end)) return null;
    const proof=await this.recovery.retireAndVerify(id,priorLease,priorRevision);
    if(!proof||proof.runId!==id||proof.lease!==priorLease||proof.revision!==priorRevision||
      proof.retired!==true||proof.quiescent!==true||!proof.evidenceId) return null;
    run.error??="restore recovered abandoned writer lease";
    run.phase="needs_attention";
    run.leaseRecoveries.push({at:now,priorLease,priorRevision,evidenceId:proof.evidenceId});
    const [recovered]=await this.q(`UPDATE ${table} SET lease=$4,state=$5::jsonb,revision=revision+1
      WHERE run_id=$1 AND lease=$2 AND revision=$3 RETURNING *`,
      [id,priorLease,priorRevision,lease,json(payload(run))]);
    return recovered?{run:rowRun(recovered),lease,revision:Number(recovered.revision)}:null;
  }
  async fence(c:Claim,phase:"apply"|"restore"){
    const [r]=await this.q(`SELECT run_id FROM ${table} WHERE run_id=$1 AND lease=$2 AND revision=$3
      AND ($4='restore' OR EXISTS(SELECT 1 FROM ${gate} WHERE singleton AND enabled))`,
      [c.run.preview.request.runId,c.lease,c.revision,phase]);
    return !!r;
  }
  async save(c:Claim){
    const id=c.run.preview.request.runId;
    const [row]=await this.q(`SELECT * FROM ${table} WHERE run_id=$1 AND lease=$2 AND revision=$3`,[id,c.lease,c.revision]);
    if(!row||!same(row.preview,c.run.preview)||!same(row.approval,c.run.approval))
      throw Error("058 immutable baseline/approval or lease changed");
    const old=rowRun(row),next=c.run;
    const monotone=(a:unknown[],b:unknown[])=>a.every(x=>b.some(y=>same(x,y)));
    if((old.calendarAttempted&&!next.calendarAttempted)||(old.eventId&&old.eventId!==next.eventId)||
      (old.calendarRemovalAttempted&&!next.calendarRemovalAttempted)||(old.error&&old.error!==next.error)||
      !monotone(old.restoreErrors,next.restoreErrors)||!monotone(old.leaseRecoveries,next.leaseRecoveries)||
      (old.activeAt!==null&&old.activeAt!==next.activeAt)||(old.restoreStartedAt!==null&&old.restoreStartedAt!==next.restoreStartedAt)||
      Object.keys(old.cameraRecords).some(k=>{
        const a=old.cameraRecords[+k],b=next.cameraRecords[+k];
        return !b||!monotone(a.attempted,b.attempted)||!monotone(a.applied,b.applied)||!monotone(a.restored,b.restored)||
          !!a.error&&a.error!==b.error||!monotone(a.restoreErrors,b.restoreErrors)||
          !monotone(old.restoreAttempts[+k],next.restoreAttempts[+k]);
      })) throw Error("058 historical journal cannot be erased");
    const [updated]=await this.q(`UPDATE ${table} SET state=$4::jsonb,revision=revision+1 WHERE run_id=$1 AND lease=$2
      AND revision=$3 RETURNING revision`,[id,c.lease,c.revision,json(payload(c.run))]);
    if(!updated) throw Error("058 journal CAS refused");
    c.revision=Number(updated.revision);
  }
  async release(c:Claim){
    // No timeout-based re-leasing: a trusted server must first independently
    // prove all outstanding requests have settled. The coordinator calls this
    // only after its transport reports quiescent, and the CAS prevents stale
    // lease holders from releasing a successor's claim.
    const [r]=await this.q(`UPDATE ${table} SET lease=NULL,revision=revision+1 WHERE run_id=$1 AND lease=$2
      AND revision=$3 RETURNING run_id`,[c.run.preview.request.runId,c.lease,c.revision]);
    if(!r) throw Error("058 lease release CAS refused");
  }
}
