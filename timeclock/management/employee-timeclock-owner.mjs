// Owner-side Timeclock domain port. Compose only with the existing Security
// personal-session authority and reviewed scoped transport. No PIN or identity
// store, browser actor, alternate attendance ledger, or manual punches.
import {createHash} from 'node:crypto';
import {isCanonicalId,isCalendarDate,utcMicros} from './attendance-validation.mjs';
import {aggregateDailyAttendanceExact,roundDailyAttendanceToMinutes} from './daily-attendance.mjs';
import {createEmployeeSchedulePtoReader} from './employee-schedule-pto-reader.mjs';
import {createRoutinePunchStage} from './routine-punch-stage.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const assert=(ok,msg='Timeclock unavailable')=>{if(!ok)throw Error(msg)};
const add=(d,n)=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const central=ms=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
const sunday=d=>add(d,-new Date(d+'T00:00:00Z').getUTCDay());
const stamp=c=>"to_char("+c+" AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";
const columns='id::text AS id,employee_id::text AS "employeeId",'+stamp('clock_in')+' AS "clockIn",'+stamp('clock_out')+' AS "clockOut",break_minutes AS "breakMinutes",status,needs_review AS "needsReview",'+stamp('updated_at')+' AS "updatedAt"';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const bounded=(r,n)=>{assert(Array.isArray(r?.rows)&&r.rows.length===r.rowCount&&r.rows.length<=n);return r.rows};
const revision=rows=>hash(rows.map(x=>[x.id,x.clockIn,x.clockOut,x.updatedAt,x.status,x.needsReview,x.breakMinutes]));
const safeEntry=({employeeId,...e})=>e;
export function createEmployeeTimeclockOwner({pool,resolveActor,verifyAuthority,enableRoutinePunches=false,environment,now=Date.now}={}){
 assert(typeof pool?.connect==='function'&&typeof resolveActor==='function'&&typeof verifyAuthority==='function'&&typeof now==='function');
 const scope=async(context,effect,input)=>{const employeeId=await resolveActor(context);assert(isCanonicalId(employeeId),'Employee authority unavailable');const decision=Object.freeze({employeeId,effect,input});const fence=async phase=>{assert(await verifyAuthority({admittedContext:context,decision,phase})===true,'Employee authority unavailable')};await fence('before-read');return {employeeId,fence,decision}};
 async function tx(mode,run){const c=await pool.connect();let done=false;try{await c.query(mode);await c.query("SET LOCAL statement_timeout = '5s'");await c.query("SET LOCAL lock_timeout = '2s'");const r=await run(c);await c.query('COMMIT');done=true;return r}finally{try{if(!done)await c.query('ROLLBACK')}finally{c.release()}}}
 async function active(c,id){assert(bounded(await c.query('SELECT id::text AS id FROM employees WHERE id=$1::bigint AND active IS TRUE',[id]),1).length===1,'Employee unavailable')}
 async function ledger(c,id,from,to){const r=await c.query("SELECT "+columns+" FROM time_entries WHERE employee_id=$1::bigint AND clock_in < (($3::date+1)::timestamp AT TIME ZONE 'America/Chicago') AND (clock_out IS NULL OR clock_out > ($2::date::timestamp AT TIME ZONE 'America/Chicago')) ORDER BY clock_in,id LIMIT 1001",[id,from,to]);const rows=bounded(r,1000);assert(rows.every(x=>x.employeeId===id&&isCanonicalId(x.id)));return rows}
 async function read({admittedContext}={}){
  const {employeeId,fence}=await scope(admittedContext,'employee-timeclock-self-read',Object.freeze({}));
  const result=await tx('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',async c=>{
   await fence('before-ledger-read');await active(c,employeeId);
   const today=central(now()),week=sunday(today),from=add(week,-21),to=add(week,6);
   const rows=await ledger(c,employeeId,from,to),open=rows.filter(x=>x.clockOut===null);
   assert(open.length<=1);
   const coverage=[];for(let d=from;d<=to;d=add(d,1))coverage.push({employeeId,date:d,approvedPtoMinutes:0,reconciled:true});
   // Closed recorded work only. Flagged/open punches are shown explicitly;
   // no false finalized or reconciled payroll claim.
   const closed=rows.filter(x=>x.clockOut!==null);
   const calc=aggregateDailyAttendanceExact({employeeId,startDate:from,endDate:to,entries:closed,coverage});
   let weeks=null;
   if(calc.status==='preview'){
    const rounded=roundDailyAttendanceToMinutes(calc);
    weeks=Array.from({length:4},(_,i)=>{const start=add(from,7*i),end=add(start,6),workedMinutes=rounded.days.filter(d=>d.date>=start&&d.date<=end).reduce((n,d)=>n+d.workedMinutes,0);return {start,end,workedMinutes,regularMinutes:Math.min(2400,workedMinutes),overtimeMinutes:Math.max(0,workedMinutes-2400)}});
   }
   const latest=bounded(await c.query('SELECT '+columns+' FROM time_entries WHERE employee_id=$1::bigint ORDER BY clock_in DESC,id DESC LIMIT 1',[employeeId]),1);
   await fence('before-disclosure');
   return {schema:'hc.timeclock.employee-attendance/1',today,from,to,clockedIn:open.length===1,openEntry:open[0]?safeEntry(open[0]):null,revision:revision(latest),entries:rows.map(safeEntry),weeks,issues:calc.issues??[],punchAvailable:enableRoutinePunches===true&&environment==='test'};
  });await fence('after-read');return result;
 }
 const stage=createRoutinePunchStage({enabled:enableRoutinePunches,environment,verifyLockedAuthority:async({admittedContext,decision,phase})=>await verifyAuthority({admittedContext,decision:{...decision,employeeId:decision.actorEmployeeId,effect:'employee-timeclock-'+decision.effect},phase})===true});
 async function punch({admittedContext,operation,requestId,expectedRevision,entryId,expectedUpdatedAt}={}){
  assert(stage&&['clock-in','clock-out'].includes(operation)&&uuid(requestId)&&typeof expectedRevision==='string'&&/^[a-f0-9]{64}$/.test(expectedRevision),'Routine punch unavailable');
  assert(operation==='clock-in'?entryId===undefined&&expectedUpdatedAt===undefined:isCanonicalId(entryId)&&typeof expectedUpdatedAt==='string','Invalid punch input');
  if(operation==='clock-out')utcMicros(expectedUpdatedAt);
  const input=Object.freeze({operation,requestId,expectedRevision,...(operation==='clock-out'?{entryId,expectedUpdatedAt}:{})});
  const {employeeId,fence}=await scope(admittedContext,'employee-timeclock-'+operation,input),fingerprint=hash(input),actor='employee:'+employeeId;
  const receipt=async c=>bounded(await c.query("SELECT after_json AS receipt FROM audit_log WHERE actor=$1 AND action='PERSONAL_PUNCH_RECEIPT' AND object_type='time_entry' AND after_json->>'requestId'=$2 LIMIT 2",[actor,requestId]),1)[0]?.receipt??null;
  const result=await tx('BEGIN',async c=>{
   // Existing tables only. PostgreSQL table locks conflict with legacy writes
   // as well as the new path, so the preflight cannot race a legacy punch or
   // payroll lock. Short bounded waits; no automatic retry or DDL.
   await c.query('LOCK TABLE pay_periods IN SHARE MODE');
   await c.query('LOCK TABLE time_entries IN SHARE ROW EXCLUSIVE MODE');
   await fence('before-effect');await active(c,employeeId);
   const prior=await receipt(c);
   if(prior){assert(prior.fingerprint===fingerprint&&prior.employeeId===employeeId&&prior.status==='committed','Request conflict');return prior}
   const latest=bounded(await c.query('SELECT '+columns+' FROM time_entries WHERE employee_id=$1::bigint ORDER BY clock_in DESC,id DESC LIMIT 1',[employeeId]),1);
   assert(revision(latest)===expectedRevision,'Attendance changed; reload before retry');
   const staged=await stage.stage(c,{operation,actorEmployeeId:employeeId,admittedContext,...(operation==='clock-out'?{entryId,expectedUpdatedAt}:{})});
   assert(staged?.status==='staged');
   const saved={status:'committed',requestId,fingerprint,employeeId,operation,entry:safeEntry(staged.entry),eventId:staged.eventId,auditId:staged.auditId};
   const q=await c.query("INSERT INTO audit_log(actor,action,object_type,object_id,after_json) VALUES($1,'PERSONAL_PUNCH_RECEIPT','time_entry',$2,$3::jsonb)",[actor,staged.entry.id,JSON.stringify(saved)]);assert(q.rowCount===1);
   assert(hash(await receipt(c))===hash(saved)||JSON.stringify((await receipt(c))?.entry)===JSON.stringify(saved.entry),'Receipt readback failed');
   await fence('before-host-commit');return saved;
  });
  // Never automatically redispatch after an uncertain commit/response.
  const c=await pool.connect();try{const p=await receipt(c);assert(p&&p.fingerprint===result.fingerprint&&p.status==='committed'&&p.entry?.id===result.entry.id,'Committed receipt unavailable');await fence('after-read');return {status:'verified',requestId,operation,entry:p.entry}}finally{c.release()}
 }
 const other=createEmployeeSchedulePtoReader({pool,resolveActor,verifyAuthority,now});
 return Object.freeze({read,schedule:other.schedule,pto:other.pto,punch});
}
