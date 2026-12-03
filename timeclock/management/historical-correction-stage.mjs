// Unmounted test-only domain stage. Caller owns the shared transaction, authorization,
// common attendance/payroll lock, idempotency, rollback, commit and committed readback.
import {buildHistoricalEntryPreflight} from './historical-entry-preflight.mjs';
import {isCanonicalId,utcMicros} from './attendance-validation.mjs';
const one=r=>r?.rowCount===1&&r.rows?.length===1?r.rows[0]:null;
const exact=(r,keys)=>r&&Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k));
const stamp=c=>`to_char(${c} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const fields=['id','employeeId','clockIn','clockOut','breakMinutes','status','needsReview','updatedAt'];
const columns=`id::text AS id,employee_id::text AS "employeeId",${stamp('clock_in')} AS "clockIn",${stamp('clock_out')} AS "clockOut",break_minutes AS "breakMinutes",status,needs_review AS "needsReview",${stamp('updated_at')} AS "updatedAt"`;
const same=(a,b)=>utcMicros(a)===utcMicros(b);
const positive=r=>r&&isCanonicalId(r.id);
const issue=(message)=>{throw Error(message);};
// Review requests have no canonical persisted schema in the legacy server. This is a
// proposed fixture DDL only; never applied automatically or exposed as an endpoint.
export const reviewRequestFixtureSql=`CREATE TABLE timeclock_review_requests(id bigint PRIMARY KEY,employee_id bigint NOT NULL REFERENCES employees(id),entry_id bigint NOT NULL REFERENCES time_entries(id),status text NOT NULL CHECK(status IN ('PENDING','RESOLVED')),revision bigint NOT NULL DEFAULT 1,resolved_by text,resolution_reason text,resolved_entry_revision timestamptz);`;
export function createHistoricalCorrectionStage({enabled=false,environment,verifyLockedAuthority}={}){
 if(enabled!==true||environment!=='test'||typeof verifyLockedAuthority!=='function')return null;
 async function stage(client,{input,observedAt,actorEmployeeId,admittedContext,entryId,expectedUpdatedAt,review}={}){
  if(typeof client?.query!=='function'||!isCanonicalId(actorEmployeeId)||!isCanonicalId(entryId)||!admittedContext)issue('Correction context unavailable');
  utcMicros(expectedUpdatedAt);
  const {proposal}=buildHistoricalEntryPreflight(input,{observedAt});
  if(review!==undefined&&(!exact(review,['requestId','expectedRevision'])||!isCanonicalId(review.requestId)||!isCanonicalId(review.expectedRevision)))issue('Invalid review request');
  const reviewTarget=review?Object.freeze({...review}):null;
  const decision=Object.freeze({effect:reviewTarget?'historical-review-repair':'historical-entry-correct',actorEmployeeId,entryId,expectedUpdatedAt,proposal,observedAt,review:reviewTarget});
  const fence=async phase=>{if(await verifyLockedAuthority({client,admittedContext,decision,phase})!==true)issue('Correction authority or common writer lock unavailable');};
  await fence('before-preflight');
  const before=one(await client.query(`SELECT ${columns} FROM time_entries WHERE id=$1::bigint AND employee_id=$2::bigint FOR UPDATE`,[entryId,proposal.employeeId]));
  if(!exact(before,fields)||before.id!==entryId||before.employeeId!==proposal.employeeId||!same(before.updatedAt,expectedUpdatedAt)||typeof before.needsReview!=='boolean'||!Number.isSafeInteger(before.breakMinutes)||before.breakMinutes<0)issue('Original entry unavailable or changed');
  const oldEnd=before.clockOut===null?observedAt:before.clockOut;
  if((before.clockOut===null?before.status!=='OPEN':!(before.status==='CLOSED'||(before.status==='AUTO_CLOSED'&&before.needsReview===true)))||utcMicros(oldEnd)<=utcMicros(before.clockIn)||utcMicros(oldEnd)>utcMicros(observedAt))issue('Invalid original interval');
  const checks=one(await client.query(`WITH affected(start_at,end_at) AS (VALUES ($2::timestamptz,$3::timestamptz),($5::timestamptz,$6::timestamptz)) SELECT EXISTS(SELECT 1 FROM employees WHERE id=$1::bigint AND active IS TRUE) AS employee_active,EXISTS(SELECT 1 FROM time_entries WHERE employee_id=$1::bigint AND id<>$4::bigint AND clock_in<$3::timestamptz AND (clock_out IS NULL OR clock_out>$2::timestamptz)) AS overlaps,EXISTS(SELECT 1 FROM pay_periods p CROSS JOIN affected b WHERE p.locked_at IS NOT NULL AND b.start_at<(((p.end_date+(7-EXTRACT(DOW FROM p.end_date)::int))::timestamp) AT TIME ZONE 'America/Chicago') AND b.end_at>(((p.start_date-EXTRACT(DOW FROM p.start_date)::int)::timestamp) AT TIME ZONE 'America/Chicago')) AS payroll_locked`,[proposal.employeeId,proposal.clockIn,proposal.clockOut,entryId,before.clockIn,oldEnd]));
  if(!exact(checks,['employee_active','overlaps','payroll_locked'])||checks.employee_active!==true||checks.overlaps!==false||checks.payroll_locked!==false)issue('Correction blocked by employee, overlap, payroll lock or unavailable evidence');
  if(reviewTarget){const r=one(await client.query(`SELECT id::text AS id FROM timeclock_review_requests WHERE id=$1::bigint AND employee_id=$2::bigint AND entry_id=$3::bigint AND revision=$4::bigint AND status='PENDING' FOR UPDATE`,[reviewTarget.requestId,proposal.employeeId,entryId,reviewTarget.expectedRevision]));if(!exact(r,['id'])||r.id!==reviewTarget.requestId)issue('Review request missing, stale or resolved');}
  await fence('before-effect');
  // Ordinary edit preserves the review flag; only a separately authorized repair clears it.
  const needsReview=reviewTarget?false:before.needsReview;
  const update=one(await client.query(`UPDATE time_entries SET clock_in=$3::timestamptz,clock_out=$4::timestamptz,break_minutes=$5::int,status='CLOSED',needs_review=$6,updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 microsecond') WHERE id=$1::bigint AND employee_id=$2::bigint AND updated_at=$7::timestamptz RETURNING id::text AS id`,[entryId,proposal.employeeId,proposal.clockIn,proposal.clockOut,proposal.breakMinutes,needsReview,expectedUpdatedAt]));
  if(!exact(update,['id'])||update.id!==entryId)issue('Correction update unverified');
  const saved=one(await client.query(`SELECT ${columns} FROM time_entries WHERE id=$1::bigint AND employee_id=$2::bigint`,[entryId,proposal.employeeId]));
  if(!exact(saved,fields)||saved.id!==entryId||saved.employeeId!==proposal.employeeId||!same(saved.clockIn,proposal.clockIn)||!same(saved.clockOut,proposal.clockOut)||saved.breakMinutes!==proposal.breakMinutes||saved.status!=='CLOSED'||saved.needsReview!==needsReview||utcMicros(saved.updatedAt)<=utcMicros(before.updatedAt))issue('Correction readback mismatch');
  const actor='employee:'+actorEmployeeId;
  const av=[entryId,actor,before.clockIn,before.clockOut,saved.clockIn,saved.clockOut,proposal.reason];
  const adj=one(await client.query(`INSERT INTO time_adjustments(time_entry_id,requested_by,approved_by,old_clock_in,old_clock_out,new_clock_in,new_clock_out,reason) VALUES($1::bigint,$2,$2,$3::timestamptz,$4::timestamptz,$5::timestamptz,$6::timestamptz,$7) RETURNING id::text AS id`,av));
  if(!exact(adj,['id'])||!positive(adj))issue('Adjustment unverified');
  const adjProof=one(await client.query(`SELECT id::text AS id FROM time_adjustments WHERE id=$8::bigint AND time_entry_id=$1::bigint AND requested_by=$2 AND approved_by=$2 AND old_clock_in=$3::timestamptz AND old_clock_out IS NOT DISTINCT FROM $4::timestamptz AND new_clock_in=$5::timestamptz AND new_clock_out=$6::timestamptz AND reason=$7`,[...av,adj.id]));
  if(!exact(adjProof,['id'])||adjProof.id!==adj.id)issue('Adjustment readback mismatch');
  if(reviewTarget){const v=[reviewTarget.requestId,proposal.employeeId,entryId,reviewTarget.expectedRevision,actor,proposal.reason,saved.updatedAt];const r=one(await client.query(`UPDATE timeclock_review_requests SET status='RESOLVED',revision=revision+1,resolved_by=$5,resolution_reason=$6,resolved_entry_revision=$7::timestamptz WHERE id=$1::bigint AND employee_id=$2::bigint AND entry_id=$3::bigint AND revision=$4::bigint AND status='PENDING' RETURNING id::text AS id`,v));if(!exact(r,['id'])||r.id!==reviewTarget.requestId)issue('Review resolution unverified');const proof=one(await client.query(`SELECT id::text AS id FROM timeclock_review_requests WHERE id=$1::bigint AND employee_id=$2::bigint AND entry_id=$3::bigint AND revision=$4::bigint+1 AND status='RESOLVED' AND resolved_by=$5 AND resolution_reason=$6 AND resolved_entry_revision=$7::timestamptz`,v));if(!exact(proof,['id'])||proof.id!==reviewTarget.requestId)issue('Review resolution readback mismatch');}
  const action=reviewTarget?'REPAIR_HISTORICAL_REVIEW':'CORRECT_HISTORICAL_ENTRY';
  const auditValues=[actor,action,entryId,JSON.stringify(before),JSON.stringify({...saved,reason:proposal.reason,adjustmentId:adj.id,reviewRequestId:reviewTarget?.requestId??null})];
  const audit=one(await client.query(`INSERT INTO audit_log(actor,action,object_type,object_id,before_json,after_json) VALUES($1,$2,'time_entry',$3,$4::jsonb,$5::jsonb) RETURNING id::text AS id`,auditValues));if(!exact(audit,['id'])||!positive(audit))issue('Correction audit unverified');
  const proof=one(await client.query(`SELECT id::text AS id FROM audit_log WHERE id=$6::bigint AND actor=$1 AND action=$2 AND object_type='time_entry' AND object_id=$3 AND before_json=$4::jsonb AND after_json=$5::jsonb`,[...auditValues,audit.id]));if(!exact(proof,['id'])||proof.id!==audit.id)issue('Correction audit readback mismatch');
  await fence('before-host-commit');
  return Object.freeze({status:'staged',entry:Object.freeze({...saved}),adjustmentId:adj.id,auditId:audit.id,reviewRequestId:reviewTarget?.requestId??null});
 }
 return Object.freeze({stage});
}
