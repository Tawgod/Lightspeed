// Timeclock-owned routine punch effect; unmounted until Core/SO approve M10
// same-client transaction, exact authority, common payroll lock and committed receipt.
// No new ledger, PIN check, network, commit, retry or browser timestamp.
import {isCanonicalId,utcMicros} from './attendance-validation.mjs';
const one=r=>r?.rowCount===1&&r.rows?.length===1?r.rows[0]:null;
const exact=(r,ks)=>r&&Object.keys(r).length===ks.length&&ks.every(k=>Object.hasOwn(r,k));
const stamp=c=>`to_char(${c} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const fields=['id','employeeId','clockIn','clockOut','breakMinutes','status','needsReview','updatedAt'];
const cols=`id::text AS id,employee_id::text AS "employeeId",${stamp('clock_in')} AS "clockIn",${stamp('clock_out')} AS "clockOut",break_minutes AS "breakMinutes",status,needs_review AS "needsReview",${stamp('updated_at')} AS "updatedAt"`;
const fail=()=>{throw Error('Routine attendance punch blocked or unverified; host must rollback');};
const same=(a,b)=>utcMicros(a)===utcMicros(b);
const valid=(r,id)=>exact(r,fields)&&isCanonicalId(r.id)&&r.employeeId===id&&Number.isSafeInteger(r.breakMinutes)&&r.breakMinutes>=0&&typeof r.needsReview==='boolean';
export function createRoutinePunchStage({enabled=false,environment,verifyLockedAuthority}={}){
 if(enabled!==true||environment!=='test'||typeof verifyLockedAuthority!=='function')return null;
 return Object.freeze({async stage(client,{operation,actorEmployeeId,admittedContext,entryId,expectedUpdatedAt,systemTargetEmployeeId,receiptContext}={}){
  const auto=operation==='auto-clock-out';
  const closing=auto||operation==='clock-out';
  // System jobs have a distinct host-owned authority, not an employee impersonation.
  if(typeof client?.query!=='function'||!admittedContext||!['clock-in','clock-out','auto-clock-out'].includes(operation)||
     (auto?(actorEmployeeId!==undefined||!isCanonicalId(systemTargetEmployeeId)):(!isCanonicalId(actorEmployeeId)||systemTargetEmployeeId!==undefined)))fail();
  const employeeId=auto?systemTargetEmployeeId:actorEmployeeId;
  if(closing?(!isCanonicalId(entryId)||typeof expectedUpdatedAt!=='string'):(entryId!==undefined||expectedUpdatedAt!==undefined))fail();
  if(closing)utcMicros(expectedUpdatedAt);
  if(receiptContext!==undefined&&(auto||!exact(receiptContext,['requestId','requestDigest'])||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(receiptContext.requestId)||!/^[a-f0-9]{64}$/.test(receiptContext.requestDigest)))fail();
  const decision=Object.freeze(auto?{effect:operation,systemActor:'SYSTEM',employeeId,entryId,expectedUpdatedAt}:{effect:operation,actorEmployeeId,entryId:entryId??null,expectedUpdatedAt:expectedUpdatedAt??null});
  const fence=async phase=>{if(await verifyLockedAuthority({client,admittedContext,decision,phase})!==true)fail();};
  await fence('before-preflight');
  const employee=one(await client.query('SELECT id::text AS id FROM employees WHERE id=$1::bigint'+(auto?'':' AND active IS TRUE')+' FOR UPDATE',[employeeId]));
  if(!exact(employee,['id'])||employee.id!==employeeId)fail();
  const time=one(await client.query("SELECT "+stamp('statement_timestamp()')+' AS "observedAt"'));
  if(!exact(time,['observedAt']))fail();
  const observedAt=time.observedAt;utcMicros(observedAt);
  const before=closing?one(await client.query('SELECT '+cols+' FROM time_entries WHERE id=$1::bigint AND employee_id=$2::bigint FOR UPDATE',[entryId,employeeId])):null;
  if(closing&&(!valid(before,employeeId)||before.id!==entryId||before.status!=='OPEN'||before.clockOut!==null||!same(before.updatedAt,expectedUpdatedAt)||utcMicros(observedAt)<=utcMicros(before.clockIn)))fail();
  const age=closing?utcMicros(observedAt)-utcMicros(before.clockIn):0n;
  if(closing&&(auto?age<50400000000n:age>=50400000000n))fail();
  // PostgreSQL computes exact 14-hour cutoff without JS Date precision loss.
  let now=observedAt;
  if(auto){const cutoff=one(await client.query('SELECT '+stamp("($1::timestamptz+interval '14 hours')")+' AS cutoff',[before.clockIn]));if(!exact(cutoff,['cutoff'])||utcMicros(cutoff.cutoff)-utcMicros(before.clockIn)!==50400000000n||utcMicros(cutoff.cutoff)>utcMicros(observedAt))fail();now=cutoff.cutoff;}
  const start=closing?before.clockIn:now;
  const checks=one(await client.query(`SELECT EXISTS(SELECT 1 FROM time_entries WHERE employee_id=$1::bigint AND ($4::bigint IS NULL OR id<>$4::bigint) AND (clock_out IS NULL OR clock_out>$2::timestamptz) AND ($4::bigint IS NULL OR clock_in<$3::timestamptz)) AS overlaps, EXISTS(SELECT 1 FROM pay_periods p WHERE p.locked_at IS NOT NULL AND $2::timestamptz<(((p.end_date+(7-EXTRACT(DOW FROM p.end_date)::int))::timestamp) AT TIME ZONE 'America/Chicago') AND (CASE WHEN $4::bigint IS NULL THEN $3::timestamptz>=(((p.start_date-EXTRACT(DOW FROM p.start_date)::int)::timestamp) AT TIME ZONE 'America/Chicago') ELSE $3::timestamptz>(((p.start_date-EXTRACT(DOW FROM p.start_date)::int)::timestamp) AT TIME ZONE 'America/Chicago') END)) AS payroll_locked`,[employeeId,start,now,closing?entryId:null]));
  if(!exact(checks,['overlaps','payroll_locked'])||checks.overlaps!==false||checks.payroll_locked!==false)fail();
  await fence('before-effect');
  const changed=one(await client.query(closing?
   "UPDATE time_entries SET clock_out=$3::timestamptz,status=$5,needs_review=$6,updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 microsecond') WHERE id=$1::bigint AND employee_id=$2::bigint AND updated_at=$4::timestamptz AND clock_out IS NULL AND status='OPEN' RETURNING id::text AS id":
   "INSERT INTO time_entries(employee_id,clock_in,status) VALUES($1::bigint,$2::timestamptz,'OPEN') RETURNING id::text AS id",
   closing?[entryId,employeeId,now,expectedUpdatedAt,auto?'AUTO_CLOSED':'CLOSED',auto?true:before.needsReview]:[employeeId,now]));
  if(!exact(changed,['id'])||!isCanonicalId(changed.id)||(closing&&changed.id!==entryId))fail();
  const saved=one(await client.query('SELECT '+cols+' FROM time_entries WHERE id=$1::bigint AND employee_id=$2::bigint',[changed.id,employeeId]));
  if(!valid(saved,employeeId)||saved.id!==changed.id||!same(saved.clockIn,start)||saved.status!==(auto?'AUTO_CLOSED':closing?'CLOSED':'OPEN')||(closing?!same(saved.clockOut,now):saved.clockOut!==null)||saved.breakMinutes!==(closing?before.breakMinutes:0)||saved.needsReview!==(auto?true:closing?before.needsReview:false))fail();
  if(closing&&utcMicros(saved.updatedAt)<=utcMicros(before.updatedAt))fail();
  utcMicros(saved.updatedAt);
  const eventType=auto?'AUTO_CLOCK_OUT':closing?'CLOCK_OUT':'CLOCK_IN',action=auto?'AUTO_CLOCK_OUT_14H':eventType,actor=auto?'SYSTEM':'employee:'+actorEmployeeId;
  const ev=[employeeId,eventType,now,auto?'server-auto-close':'shared-timeclock'];
  const event=one(await client.query("INSERT INTO clock_events(employee_id,event_type,timestamp_utc,source) VALUES($1::bigint,$2,$3::timestamptz,$4) RETURNING id::text AS id",ev));
  if(!exact(event,['id'])||!isCanonicalId(event.id))fail();
  const eventProof=one(await client.query("SELECT id::text AS id FROM clock_events WHERE id=$5::bigint AND employee_id=$1::bigint AND event_type=$2 AND timestamp_utc=$3::timestamptz AND source=$4",[...ev,event.id]));
  if(!exact(eventProof,['id'])||eventProof.id!==event.id)fail();
  const av=[actor,action,saved.id,before===null?null:JSON.stringify(before),JSON.stringify({...saved,clockEventId:event.id,...(receiptContext??{})})];
  const audit=one(await client.query("INSERT INTO audit_log(actor,action,object_type,object_id,before_json,after_json) VALUES($1,$2,'time_entry',$3,$4::jsonb,$5::jsonb) RETURNING id::text AS id",av));
  if(!exact(audit,['id'])||!isCanonicalId(audit.id))fail();
  const proof=one(await client.query("SELECT id::text AS id FROM audit_log WHERE id=$6::bigint AND actor=$1 AND action=$2 AND object_type='time_entry' AND object_id=$3 AND before_json IS NOT DISTINCT FROM $4::jsonb AND after_json=$5::jsonb",[...av,audit.id]));
  if(!exact(proof,['id'])||proof.id!==audit.id)fail();
  await fence('before-host-commit');
  return Object.freeze({status:'staged',entry:Object.freeze({...saved}),eventId:event.id,auditId:audit.id});
 }});
}
