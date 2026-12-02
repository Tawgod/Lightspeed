// Timeclock-owned effect staging for a historical closed entry. Unmounted/test-only.
// Shared transaction host owns authorization, idempotency, the common attendance/payroll
// writer lock, rollback on ANY throw, commit and authorized committed readback.
import {buildHistoricalEntryPreflight,interpretHistoricalEntryPreflight} from './historical-entry-preflight.mjs';
import {isCanonicalId,utcMicros} from './attendance-validation.mjs';
const one=r=>r?.rowCount===1&&Array.isArray(r.rows)&&r.rows.length===1?r.rows[0]:null;
const stamp=column=>`to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const same=(a,b)=>utcMicros(a)===utcMicros(b);
const receiptFields=['id','employeeId','clockIn','clockOut','breakMinutes','status','needsReview','updatedAt'];
const exact=(v,keys)=>v&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
// verifyLockedAuthority is the existing transaction host's independently checked fence,
// not supplied by a browser or a new permission evaluator. Exact operation ID TBD with SO.
export function createHistoricalEntryStage({enabled=false,environment,verifyLockedAuthority}={}){
 if(enabled!==true||environment!=='test'||typeof verifyLockedAuthority!=='function')return null;
 return Object.freeze({async stage(client,{input,observedAt,actorEmployeeId,admittedContext}={}){
  if(typeof client?.query!=='function'||!isCanonicalId(actorEmployeeId)||!admittedContext)throw Error('Historical entry transaction unavailable');
  const {proposal,query}=buildHistoricalEntryPreflight(input,{observedAt});
  const decision=Object.freeze({effect:'historical-entry-create',actorEmployeeId,proposal,observedAt});
  const fence=async phase=>{if(await verifyLockedAuthority({client,admittedContext,decision,phase})!==true)throw Error('Historical entry authority or common writer lock unavailable');};
  await fence('before-preflight');
  const result=interpretHistoricalEntryPreflight(await client.query(query));
  if(result.status!=='preview')throw Error('Historical entry blocked: '+(result.issues?.join(',')??'UNAVAILABLE'));
  await fence('before-effect');
  const row=one(await client.query(`INSERT INTO time_entries(employee_id,clock_in,clock_out,break_minutes,status,needs_review) VALUES($1::bigint,$2::timestamptz,$3::timestamptz,$4::int,'CLOSED',FALSE) RETURNING id::text AS id`,[proposal.employeeId,proposal.clockIn,proposal.clockOut,proposal.breakMinutes]));
  if(!exact(row,['id'])||!isCanonicalId(row.id))throw Error('Historical entry insert unverified');
  const id=row.id;
  const saved=one(await client.query(`SELECT id::text AS id,employee_id::text AS "employeeId",${stamp('clock_in')} AS "clockIn",${stamp('clock_out')} AS "clockOut",break_minutes AS "breakMinutes",status,needs_review AS "needsReview",${stamp('updated_at')} AS "updatedAt" FROM time_entries WHERE id=$1::bigint AND employee_id=$2::bigint`,[id,proposal.employeeId]));
  if(!exact(saved,receiptFields)||saved.id!==id||saved.employeeId!==proposal.employeeId||!same(saved.clockIn,proposal.clockIn)||!same(saved.clockOut,proposal.clockOut)||saved.breakMinutes!==proposal.breakMinutes||saved.status!=='CLOSED'||saved.needsReview!==false)throw Error('Historical entry readback mismatch');
  utcMicros(saved.updatedAt);
  const auditPayload=JSON.stringify({...saved,reason:proposal.reason});
  const actor='employee:'+actorEmployeeId;
  const audit=one(await client.query(`INSERT INTO audit_log(actor,action,object_type,object_id,before_json,after_json) VALUES($1,'CREATE_HISTORICAL_ENTRY','time_entry',$2,NULL,$3::jsonb) RETURNING id::text AS id`,[actor,id,auditPayload]));
  if(!exact(audit,['id'])||!isCanonicalId(audit.id))throw Error('Historical entry audit unverified');
  const verified=one(await client.query(`SELECT id::text AS id FROM audit_log WHERE id=$1::bigint AND actor=$2 AND action='CREATE_HISTORICAL_ENTRY' AND object_type='time_entry' AND object_id=$3 AND before_json IS NULL AND after_json=$4::jsonb`,[audit.id,actor,id,auditPayload]));
  if(!exact(verified,['id'])||verified.id!==audit.id)throw Error('Historical entry audit readback mismatch');
  await fence('before-host-commit');
  // Never report committed or disclose this receipt to a client from the stage.
  return Object.freeze({status:'staged',entry:Object.freeze({...saved}),auditId:audit.id});
 }});
}
