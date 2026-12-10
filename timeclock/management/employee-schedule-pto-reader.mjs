// Existing Timeclock owner DB only. No independent identity, DB, listener or mutation.
// Trusted shared Security host passes admittedContext, resolves the current actor
// and enforces exact self-read scope before each disclosure. Never take an employee ID from HTTP input.
import {isCanonicalId,isCalendarDate} from './attendance-validation.mjs';
const fail=(ok,msg)=>{if(!ok)throw Error(msg)};
const addDays=(d,n)=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const time=/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/;
const bounded=(r,n)=>{fail(Array.isArray(r?.rows)&&r.rows.length===r.rowCount&&r.rows.length<=n,'Employee source incomplete');return r.rows};
const statuses=new Set(['PENDING','APPROVED','DENIED','CANCELLED']);
const centralDate=now=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
export function createEmployeeSchedulePtoReader({pool,resolveActor,verifyAuthority,now=Date.now,maxRows=1000}={}){
 fail(typeof pool?.connect==='function'&&typeof resolveActor==='function'&&typeof verifyAuthority==='function'&&typeof now==='function'&&Number.isSafeInteger(maxRows)&&maxRows>0&&maxRows<=2000,'Existing Timeclock pool and shared authority required');
 async function read(kind,{from,to,admittedContext}={}){
  fail(admittedContext&&isCalendarDate(from)&&isCalendarDate(to)&&from<=to&&to<=addDays(from,92),'Invalid employee date range');
  const actor=await resolveActor(admittedContext);
  fail(isCanonicalId(actor),'Employee identity unavailable');
  const decision=Object.freeze({effect:kind==='schedule'?'employee-schedule-self-read':'employee-pto-self-read',employeeId:actor,from,to});
  const fence=async phase=>{fail(await verifyAuthority({admittedContext,decision,phase})===true,'Employee authority unavailable')};
  await fence('before-read');
  const c=await pool.connect();let done=false;
  try{
   await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   await c.query("SET LOCAL statement_timeout = '5s'");
   await fence('before-ledger-read');
   const people=bounded(await c.query('SELECT id::text AS id,active,pto_eligible AS "ptoEligible" FROM employees WHERE id=$1::bigint',[actor]),1);
   fail(people.length===1&&people[0].id===actor&&people[0].active===true&&typeof people[0].ptoEligible==='boolean','Employee unavailable');
   const today=centralDate(now());let data;
   if(kind==='schedule'){
    // Do not expose coworkers, coverage request identity, notes, notification roles or audit actors.
    const shifts=bounded(await c.query("SELECT id::text AS id,shift_date::text AS date,start_time::text AS start,end_time::text AS end,status FROM shifts WHERE shift_date BETWEEN $1::date AND $2::date AND ((status IN ('SCHEDULED','CLAIMED') AND employee_id=$3::bigint) OR (status='OPEN' AND employee_id IS NULL AND claimed_by_employee_id IS NULL AND shift_date >= $4::date)) ORDER BY shift_date,start_time,id LIMIT $5::int",[from,to,actor,today,maxRows+1]),maxRows);
    fail(shifts.every(s=>isCanonicalId(s.id)&&isCalendarDate(s.date)&&s.date>=from&&s.date<=to&&time.test(s.start)&&time.test(s.end)&&s.start<s.end&&['SCHEDULED','CLAIMED','OPEN'].includes(s.status))&&new Set(shifts.map(s=>s.id)).size===shifts.length,'Invalid schedule records');
    const hours=bounded(await c.query('SELECT day_of_week AS "day",is_closed AS "closed",open_time::text AS "open",close_time::text AS "close" FROM store_hours ORDER BY day_of_week'),7);
    fail(hours.every(h=>Number.isInteger(h.day)&&h.day>=0&&h.day<=6&&typeof h.closed==='boolean'&&(h.closed||time.test(h.open)&&time.test(h.close)&&h.open<h.close))&&new Set(hours.map(h=>h.day)).size===hours.length,'Invalid store hours');
    data={shifts,storeHours:hours};
   }else{
    const requests=bounded(await c.query('SELECT id::text AS id,start_date::text AS "startDate",end_date::text AS "endDate",use_pto AS "usePto",pto_hours::text AS "requestedHours",status,reason,manager_note AS "managerNote",reviewed_at::text AS "reviewedAt" FROM time_off_requests WHERE employee_id=$1::bigint AND start_date <= $3::date AND end_date >= $2::date ORDER BY start_date DESC,id DESC LIMIT $4::int',[actor,from,to,maxRows+1]),maxRows);
    fail(requests.every(r=>isCanonicalId(r.id)&&isCalendarDate(r.startDate)&&isCalendarDate(r.endDate)&&r.startDate<=r.endDate&&typeof r.usePto==='boolean'&&statuses.has(r.status))&&new Set(requests.map(r=>r.id)).size===requests.length,'Invalid time-off records');
    // Approval status is not an accrued balance or verified payroll payment.
    data={ptoEligible:people[0].ptoEligible,balance:{status:'external-authority',availableMinutes:null},requests};
   }
   const result={schema:'hc.timeclock.employee-'+kind+'/1',from,to,today,timeZone:'America/Chicago',...data};
   fail(Buffer.byteLength(JSON.stringify(result))<=1024*1024,'Employee report exceeds disclosure bound');
   await fence('before-disclosure');
   await c.query('COMMIT');done=true;
   await fence('after-read');
   return result;
  }finally{try{if(!done)await c.query('ROLLBACK')}finally{c.release()}}
 }
 return Object.freeze({schedule:args=>read('schedule',args),pto:args=>read('pto',args)});
}
