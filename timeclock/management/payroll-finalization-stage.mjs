// Test-only, unmounted initial finalization. Shared host owns transaction, common
// attendance/payroll lock, exact grants, idempotency, rollback, commit and committed readback.
import {createHash} from 'node:crypto';
import {preparePayrollSnapshot} from './payroll-snapshot.mjs';
import {isCanonicalId,isCalendarDate,utcMicros} from './attendance-validation.mjs';
const one=r=>r?.rowCount===1&&r.rows?.length===1?r.rows[0]:null;
const exact=(r,keys)=>r&&Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k));
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const revision=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const fail=message=>{throw Error(message);};
const hash=s=>createHash('sha256').update(s).digest('hex');
// Proposed fixture table only. No DDL executes here. Production role must deny update/delete.
// Initial snapshot only; subsequent linked amendments require Admin policy and separate authority.
export const payrollSnapshotFixtureSql=`CREATE TABLE timeclock_payroll_snapshots(period_id bigint PRIMARY KEY REFERENCES pay_periods(id),source_revision text NOT NULL,digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),manifest_text text NOT NULL,finalized_by text NOT NULL,finalized_at timestamptz NOT NULL,reason text NOT NULL);`;
export function createPayrollFinalizationStage({enabled=false,environment,verifyLockedAuthority,readLockedPayrollInput}={}){
 if(enabled!==true||environment!=='test'||typeof verifyLockedAuthority!=='function'||typeof readLockedPayrollInput!=='function')return null;
 return Object.freeze({async stage(client,{startDate,endDate,sourceRevision,expectedDigest,observedAt,actorEmployeeId,reason,admittedContext}={}){
  if(typeof client?.query!=='function'||!admittedContext||!isCanonicalId(actorEmployeeId)||!isCalendarDate(startDate)||!isCalendarDate(endDate)||!revision(sourceRevision)||!digest(expectedDigest)||typeof reason!=='string'||!reason.trim()||reason.trim().length>1000)fail('Invalid payroll finalization context');
  utcMicros(observedAt);
  const decision=Object.freeze({effect:'payroll-initial-finalize',startDate,endDate,sourceRevision,expectedDigest,observedAt,actorEmployeeId,reason:reason.trim()});
  const fence=async phase=>{if(await verifyLockedAuthority({client,admittedContext,decision,phase})!==true)fail('Payroll authority or common writer lock unavailable');};
  await fence('before-preflight');
  // Never accept roster, worked minutes, PTO or manifest from the browser. Host obtains
  // complete independently reconciled source under the same common transaction lock.
  const input=await readLockedPayrollInput({client,admittedContext,decision});
  if(!input||input.startDate!==startDate||input.endDate!==endDate||input.sourceRevision!==sourceRevision)fail('Payroll source changed or unavailable');
  const snapshot=preparePayrollSnapshot(input);
  if(snapshot.status!=='preview'||snapshot.digest!==expectedDigest)fail('Payroll snapshot incomplete or changed');
  const centralDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(observedAt));
  const day=Object.fromEntries(centralDate.map(x=>[x.type,x.value]));
  const date=`${day.year}-${day.month}-${day.day}`;
  // Conservative full surrounding workweek rule, pending Admin acceptance of payroll deadlines.
  if(snapshot.manifest.employees.some(e=>e.coverageEnd>=date))fail('Payroll coverage has not ended');
  const manifestText=JSON.stringify(snapshot.manifest);
  const actor='employee:'+actorEmployeeId;
  await fence('before-effect');
  const lock=one(await client.query(`INSERT INTO pay_periods(start_date,end_date,locked_at,locked_by) VALUES($1::date,$2::date,$3::timestamptz,$4) ON CONFLICT(start_date,end_date) DO UPDATE SET locked_at=excluded.locked_at,locked_by=excluded.locked_by WHERE pay_periods.locked_at IS NULL RETURNING id::text AS id`,[startDate,endDate,observedAt,actor]));
  if(!exact(lock,['id'])||!isCanonicalId(lock.id))fail('Payroll period already locked or lock unverified');
  const v=[lock.id,sourceRevision,snapshot.digest,manifestText,actor,observedAt,decision.reason];
  const stored=one(await client.query(`INSERT INTO timeclock_payroll_snapshots(period_id,source_revision,digest,manifest_text,finalized_by,finalized_at,reason) VALUES($1::bigint,$2,$3,$4,$5,$6::timestamptz,$7) RETURNING period_id::text AS id`,v));
  if(!exact(stored,['id'])||stored.id!==lock.id)fail('Payroll snapshot insert unverified');
  const proof=one(await client.query(`SELECT s.period_id::text AS id,s.manifest_text AS "manifestText",s.digest FROM timeclock_payroll_snapshots s JOIN pay_periods p ON p.id=s.period_id WHERE s.period_id=$1::bigint AND s.source_revision=$2 AND s.digest=$3 AND s.manifest_text=$4 AND s.finalized_by=$5 AND s.finalized_at=$6::timestamptz AND s.reason=$7 AND p.locked_by=$5 AND p.locked_at=$6::timestamptz AND p.start_date=$8::date AND p.end_date=$9::date`,[...v,startDate,endDate]));
  if(!exact(proof,['id','manifestText','digest'])||proof.id!==lock.id||proof.manifestText!==manifestText||proof.digest!==snapshot.digest||hash(proof.manifestText)!==snapshot.digest)fail('Payroll snapshot or lock readback mismatch');
  const auditValues=[actor,lock.id,JSON.stringify({startDate,endDate,sourceRevision,digest:snapshot.digest,reason:decision.reason})];
  const audit=one(await client.query(`INSERT INTO audit_log(actor,action,object_type,object_id,before_json,after_json) VALUES($1,'FINALIZE_PAYROLL','pay_period',$2,NULL,$3::jsonb) RETURNING id::text AS id`,auditValues));
  if(!exact(audit,['id'])||!isCanonicalId(audit.id))fail('Payroll audit unverified');
  const auditProof=one(await client.query(`SELECT id::text AS id FROM audit_log WHERE id=$4::bigint AND actor=$1 AND action='FINALIZE_PAYROLL' AND object_type='pay_period' AND object_id=$2 AND before_json IS NULL AND after_json=$3::jsonb`,[...auditValues,audit.id]));
  if(!exact(auditProof,['id'])||auditProof.id!==audit.id)fail('Payroll audit readback mismatch');
  await fence('before-host-commit');
  return Object.freeze({status:'staged',periodId:lock.id,digest:snapshot.digest,auditId:audit.id});
 }});
}
