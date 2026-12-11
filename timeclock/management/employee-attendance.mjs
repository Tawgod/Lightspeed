// Timeclock owner-side personal attendance; reuse routine punch stage and
// existing atomic audit as the request receipt. No new identity, DB, ledger,
// browser timestamp or manual-entry operation. Mount only via shared Security.
import {createHash} from 'node:crypto';
import {isCanonicalId,isCalendarDate,utcMicros} from './attendance-validation.mjs';
import {createRoutinePunchStage} from './routine-punch-stage.mjs';
const ok=(v,m='Attendance unavailable')=>{if(!v)throw Error(m)};
const exact=(x,k)=>x&&typeof x==='object'&&Object.keys(x).length===k.length&&k.every(n=>Object.hasOwn(x,n));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const stamp=c=>"to_char("+c+" AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";
const cols='id::text AS id,employee_id::text AS "employeeId",'+stamp('clock_in')+' AS "clockIn",'+stamp('clock_out')+' AS "clockOut",'+stamp('updated_at')+' AS "updatedAt",status,break_minutes AS "breakMinutes",needs_review AS "needsReview"';
const rows=(r,n)=>{ok(Array.isArray(r?.rows)&&r.rows.length===r.rowCount&&r.rows.length<=n);return r.rows};
const next=(d,n)=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const date=now=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const valid=(r,id)=>r&&isCanonicalId(r.id)&&r.employeeId===id&&typeof r.needsReview==='boolean'&&Number.isSafeInteger(r.breakMinutes)&&r.breakMinutes>=0&&['OPEN','CLOSED','AUTO_CLOSED'].includes(r.status)&&(r.status==='OPEN')===(r.clockOut===null)&&typeof utcMicros(r.clockIn)==='bigint'&&typeof utcMicros(r.updatedAt)==='bigint'&&(r.clockOut===null||utcMicros(r.clockOut)>utcMicros(r.clockIn));
export function createEmployeeAttendance({pool,resolveActor,verifyAuthority,enablePunches=false,now=Date.now}={}){
 ok(typeof pool?.connect==='function'&&[resolveActor,verifyAuthority,now].every(f=>typeof f==='function'),'Existing Timeclock owner pool and current personal authority required');
 async function actor(context){const id=await resolveActor(context);ok(isCanonicalId(id));return id}
 async function fence(context,decision,phase,client){ok(await verifyAuthority({admittedContext:context,decision,phase,client})===true,'Attendance authority unavailable')}
 async function transact(readOnly,fn){
  const c=await pool.connect();let committed=false;
  try{await c.query(readOnly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');
   await c.query("SET LOCAL statement_timeout = '5s'");await c.query("SET LOCAL lock_timeout = '2s'");
   const r=await fn(c);await c.query('COMMIT');committed=true;return r;
  }finally{try{if(!committed)await c.query('ROLLBACK')}finally{c.release()}}
 }
 const active=async(c,id)=>ok(rows(await c.query('SELECT id::text AS id FROM employees WHERE id=$1::bigint AND active IS TRUE',[id]),1)[0]?.id===id);
 const receipt=async(c,id,requestId)=>rows(await c.query("SELECT id::text AS id,action,object_id AS \"entryId\",after_json AS result FROM audit_log WHERE actor=$1 AND action IN ('CLOCK_IN','CLOCK_OUT') AND after_json->>'requestId'=$2 LIMIT 2",['employee:'+id,requestId]),1)[0]??null;
 const validateReceipt=(r,id,decision,hash)=>{
  ok(r&&isCanonicalId(r.id)&&r.action===(decision.operation==='clock-in'?'CLOCK_IN':'CLOCK_OUT')&&valid(r.result,id)&&r.entryId===r.result.id&&r.result.requestId===decision.requestId&&r.result.requestDigest===hash&&isCanonicalId(r.result.clockEventId),'Request conflict or receipt unavailable');
  return {status:'verified',requestId:decision.requestId,entry:{id:r.result.id,employeeId:id,clockIn:r.result.clockIn,clockOut:r.result.clockOut,updatedAt:r.result.updatedAt,breakMinutes:r.result.breakMinutes,status:r.result.status,needsReview:r.result.needsReview},auditId:r.id};
 };
 async function read({admittedContext,from,to}={}){
  const id=await actor(admittedContext),today=date(now());from=from??next(today,-13);to=to??today;
  ok(isCalendarDate(from)&&isCalendarDate(to)&&from<=to&&to<=next(from,92),'Invalid date range');
  const decision=Object.freeze({effect:'employee-attendance-self-read',employeeId:id,from,to});
  await fence(admittedContext,decision,'before-read');
  const data=await transact(true,async c=>{
   await fence(admittedContext,decision,'before-ledger-read',c);await active(c,id);
   const open=rows(await c.query('SELECT '+cols+' FROM time_entries WHERE employee_id=$1::bigint AND clock_out IS NULL LIMIT 2',[id]),1)[0]??null;
   const history=rows(await c.query('SELECT '+cols+" FROM time_entries WHERE employee_id=$1::bigint AND clock_in < (($3::date+1)::timestamp AT TIME ZONE 'America/Chicago') AND (clock_out IS NULL OR clock_out > ($2::date::timestamp AT TIME ZONE 'America/Chicago')) ORDER BY clock_in DESC,id DESC LIMIT 1001",[id,from,to]),1000);
   ok((open===null||valid(open,id))&&history.every(r=>valid(r,id)));
   await fence(admittedContext,decision,'before-disclosure',c);
   return {schema:'hc.timeclock.personal-attendance/1',employeeId:id,from,to,today,open,history,punchAvailable:enablePunches===true,timeZone:'America/Chicago'};
  });
  await fence(admittedContext,decision,'after-read');return data;
 }
 async function punch({admittedContext,input}={}){
  ok(enablePunches===true,'Clocking is not enabled');
  const id=await actor(admittedContext),closing=input?.operation==='clock-out';
  ok(exact(input,closing?['operation','requestId','entryId','expectedUpdatedAt']:['operation','requestId'])&&['clock-in','clock-out'].includes(input.operation)&&uuid.test(input.requestId),'Invalid punch request');
  if(closing)ok(isCanonicalId(input.entryId)&&typeof utcMicros(input.expectedUpdatedAt)==='bigint','Invalid punch predecessor');
  const decision=Object.freeze({effect:'employee-attendance-punch',employeeId:id,...input}),hash=digest([id,input.operation,input.entryId??null,input.expectedUpdatedAt??null,input.requestId]);
  await fence(admittedContext,decision,'before-punch');
  const result=await transact(false,async c=>{
   // Serialize only the brief attendance/pay-period write transaction against
   // existing writers, including legacy routes and the auto-close sweep.
   // Lock timeout fails closed; no client retry or new lock/receipt table.
   await c.query('LOCK TABLE pay_periods, time_entries IN SHARE ROW EXCLUSIVE MODE');
   await fence(admittedContext,decision,'under-lock',c);await active(c,id);
   const prior=await receipt(c,id,input.requestId);
   if(prior){const r=validateReceipt(prior,id,decision,hash);await fence(admittedContext,decision,'before-commit',c);return r}
   const stage=createRoutinePunchStage({enabled:true,environment:'test',verifyLockedAuthority:async q=>{
    if(q.client!==c||q.admittedContext!==admittedContext||q.decision.actorEmployeeId!==id||q.decision.effect!==input.operation)return false;
    await fence(admittedContext,decision,q.phase,c);return true;
   }});
   const staged=await stage.stage(c,{operation:input.operation,actorEmployeeId:id,admittedContext,...(closing?{entryId:input.entryId,expectedUpdatedAt:input.expectedUpdatedAt}:{}),receiptContext:{requestId:input.requestId,requestDigest:hash}});
   const saved=validateReceipt(await receipt(c,id,input.requestId),id,decision,hash);
   ok(saved.auditId===staged.auditId&&saved.entry.id===staged.entry.id,'Receipt mismatch');
   await fence(admittedContext,decision,'before-commit',c);return saved;
  });
  // An unknown commit/readback must be resolved using this same request ID.
  // Never claim success from a staged result.
  const verified=await transact(true,async c=>{await fence(admittedContext,decision,'before-receipt-disclosure',c);return validateReceipt(await receipt(c,id,input.requestId),id,decision,hash)});
  ok(verified.auditId===result.auditId&&verified.entry.id===result.entry.id);
  await fence(admittedContext,decision,'after-commit');return verified;
 }
 return Object.freeze({read,punch});
}
