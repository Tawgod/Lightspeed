// Owner-side canonical reporting port; no listener, credentials, DDL, or writes.
// The shared host supplies current whole-payroll disclosure authority.
import {createHash} from 'node:crypto';
import {isCanonicalId,isCalendarDate} from './attendance-validation.mjs';
import {aggregateDailyAttendance,aggregateDailyAttendanceExact,roundDailyAttendanceToMinutes} from './daily-attendance.mjs';
import {previewPayroll,allocatePayrollWorkweek} from './payroll-preview.mjs';
import {preparePayrollSnapshot,exportPayrollPreviewCsv} from './payroll-snapshot.mjs';
const minute=60000000n,weekLimit=2400n*minute;
const next=date=>{const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)};
const stamp=col=>"to_char("+col+" AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const dayList=(start,end)=>{const days=[];for(let d=start;d<=end;d=next(d)){assert(days.length<42,'Invalid coverage');days.push(d)}return days};
const centralDate=instant=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(instant)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
const bounded=(r,n)=>{assert(Array.isArray(r?.rows)&&r.rowCount===r.rows.length&&r.rows.length<=n,'Payroll source incomplete or too large');return r.rows};
const exact=(v,keys)=>v&&typeof v==='object'&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const amount=a=>({workedMicros:a.total.toString(),regularMicros:a.regularTotal.toString(),overtimeMicros:a.overtimeTotal.toString()});
const minuteAmount=a=>({workedMinutes:a.total,regularMinutes:a.regularTotal,overtimeMinutes:a.overtimeTotal});
const validRow=r=>isCanonicalId(r.id)&&isCanonicalId(r.employeeId);

export function createPayrollAdminReader({pool,verifyAuthority,readReconciledCoverage,now=Date.now,maxEntries=20000,maxEmployees=1000,maxRequests=20000}={}){
 if(typeof pool?.connect!=='function'||typeof verifyAuthority!=='function'||typeof now!=='function'||![maxEntries,maxEmployees,maxRequests].every(n=>Number.isSafeInteger(n)&&n>0&&n<=20000))throw TypeError('Existing Timeclock pool and reviewed payroll authority required');
 return Object.freeze({async read({startDate,endDate,admittedContext}={}){
  assert(admittedContext&&isCalendarDate(startDate)&&isCalendarDate(endDate),'Invalid payroll request');
  const {coverageStart,coverageEnd}=previewPayroll({employeeId:'1',startDate,endDate,days:[]});
  const decision=Object.freeze({effect:'payroll-report-read',startDate,endDate,coverageStart,coverageEnd});
  const fence=async phase=>{assert(await verifyAuthority({admittedContext,decision,phase})===true,'Payroll authority unavailable')};
  await fence('before-read');
  const client=await pool.connect();let committed=false;
  try{
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   await client.query("SET LOCAL statement_timeout = '5s'");
   await client.query("SET LOCAL lock_timeout = '2s'");
   await fence('before-ledger-read');
   const employees=bounded(await client.query('SELECT id::text AS id,name,active FROM employees ORDER BY id LIMIT $1::int',[maxEmployees+1]),maxEmployees);
   assert(employees.every(e=>isCanonicalId(e.id)&&typeof e.name==='string'&&typeof e.active==='boolean')&&new Set(employees.map(e=>e.id)).size===employees.length,'Invalid roster');
   const roster=new Map(employees.map(e=>[e.id,{...e,entries:[],pto:[]}]));
   const entries=bounded(await client.query('SELECT id::text AS id,employee_id::text AS "employeeId",'+stamp('clock_in')+' AS "clockIn",'+stamp('clock_out')+' AS "clockOut",break_minutes AS "breakMinutes",needs_review AS "needsReview",status,'+stamp('updated_at')+' AS "updatedAt" FROM time_entries WHERE clock_in < (($2::date+1)::timestamp AT TIME ZONE \'America/Chicago\') AND (clock_out IS NULL OR clock_out > ($1::date::timestamp AT TIME ZONE \'America/Chicago\')) ORDER BY employee_id,clock_in,id LIMIT $3::int',[coverageStart,coverageEnd,maxEntries+1]),maxEntries);
   const pto=bounded(await client.query('SELECT id::text AS id,employee_id::text AS "employeeId",start_date::text AS "startDate",end_date::text AS "endDate",use_pto AS "usePto",pto_hours::text AS "ptoHours",status FROM time_off_requests WHERE start_date <= $2::date AND end_date >= $1::date ORDER BY employee_id,start_date,id LIMIT $3::int',[coverageStart,coverageEnd,maxRequests+1]),maxRequests);
   const periods=bounded(await client.query('SELECT id::text AS id,locked_at IS NOT NULL AS locked FROM pay_periods WHERE start_date=$1::date AND end_date=$2::date',[startDate,endDate]),1);
   assert(periods.every(p=>isCanonicalId(p.id)&&typeof p.locked==='boolean'),'Invalid pay period');
   for(const rows of [entries,pto])assert(rows.every(r=>validRow(r)&&roster.has(r.employeeId))&&new Set(rows.map(r=>r.id)).size===rows.length,'Incomplete or duplicate roster evidence');
   for(const e of entries){assert(['OPEN','CLOSED','AUTO_CLOSED'].includes(e.status)&&(e.status==='OPEN')===(e.clockOut===null),'Invalid attendance status');roster.get(e.employeeId).entries.push(e)}
   for(const p of pto){assert(isCalendarDate(p.startDate)&&isCalendarDate(p.endDate)&&p.startDate<=p.endDate&&typeof p.usePto==='boolean'&&['PENDING','APPROVED','DENIED','CANCELLED'].includes(p.status),'Invalid PTO request');roster.get(p.employeeId).pto.push(p)}
   const sourceRevision='payroll:'+hash({rounding:'weekly-cumulative-nearest-minute-v1',decision,employees,entries,pto,periods});
   const dates=dayList(coverageStart,coverageEnd),issues=[],rows=[];
   const elapsed=coverageEnd<centralDate(now());
   if(!elapsed)issues.push({code:'WORKWEEK_NOT_COMPLETE'});
   if(periods[0]?.locked)issues.push({code:'PERIOD_ALREADY_LOCKED'});
   let sum={total:0n,regularTotal:0n,overtimeTotal:0n},minuteSum={total:0,regularTotal:0,overtimeTotal:0},allObserved=employees.length>0;
   for(const employee of roster.values()){
    const {id:employeeId,name,active,entries:attendance,pto:requests}=employee;
    // Zero-PTO placeholders ONLY for observed worked-time arithmetic;
    // never evidence of reconciled attendance or authoritative PTO balances.
    const observed=aggregateDailyAttendanceExact({employeeId,startDate:coverageStart,endDate:coverageEnd,entries:attendance,coverage:dates.map(date=>({employeeId,date,approvedPtoMinutes:0,reconciled:true}))});
    let worked=null,days=[],weeks=[];
    if(observed.status==='preview'){
     const a=allocatePayrollWorkweek({startDate,endDate,coverageStart,coverageEnd,byDay:new Map(observed.days.map(d=>[d.date,d])),zero:0n,weeklyLimit:weekLimit,worked:r=>r.workedMicros});
     worked=amount(a);days=a.allocations.map(d=>({date:d.date,workedMicros:d.worked.toString(),regularMicros:d.regular.toString(),overtimeMicros:d.overtime.toString()}));
     for(const k of Object.keys(sum))sum[k]+=a[k];
     const rounded=roundDailyAttendanceToMinutes(observed),byDay=new Map(rounded.days.map(d=>[d.date,d]));
     const alloc=(startDate,endDate)=>allocatePayrollWorkweek({startDate,endDate,coverageStart,coverageEnd,byDay,zero:0,weeklyLimit:2400,worked:r=>r.workedMinutes});
     const m=alloc(startDate,endDate);
     Object.assign(worked,minuteAmount(m));
     for(const [i,d] of days.entries())Object.assign(d,{workedMinutes:m.allocations[i].worked,regularMinutes:m.allocations[i].regular,overtimeMinutes:m.allocations[i].overtime});
     for(const k of Object.keys(minuteSum))minuteSum[k]+=m[k];
     for(let i=0;i<dates.length;i+=7){
      const weekStart=dates[i],weekEnd=dates[i+6];
      weeks.push({startDate:weekStart,endDate:weekEnd,elapsed:weekEnd<centralDate(now()),...minuteAmount(alloc(weekStart,weekEnd))});
     }
    }else{allObserved=false;for(const issue of observed.issues)issues.push({employeeId,...issue})}
    for(const p of requests)if(p.usePto&&p.status==='PENDING')issues.push({employeeId,requestId:p.id,code:'PTO_PENDING'});
    for(const p of requests)if(p.usePto&&p.status==='APPROVED'&&p.startDate!==p.endDate)issues.push({employeeId,requestId:p.id,code:'PTO_DAILY_ALLOCATION_REQUIRED'});
    rows.push({employeeId,name,active,worked,days,weeks,entries:attendance,pto:requests});
   }
   let preview=null;
   // Only independent host-authorized whole-roster/daily coverage can unlock export.
   if(typeof readReconciledCoverage==='function'&&employees.length&&elapsed&&!periods[0]?.locked){
    const evidence=await readReconciledCoverage({client,admittedContext,decision,sourceRevision});
    if(exact(evidence,['sourceRevision','coverage'])&&evidence.sourceRevision===sourceRevision&&Array.isArray(evidence.coverage)&&evidence.coverage.length<=42000){
     const byEmployee=new Map(employees.map(e=>[e.id,[]]));let complete=true;
     for(const d of evidence.coverage){if(!exact(d,['employeeId','date','approvedPtoMinutes','reconciled'])||!byEmployee.has(d.employeeId)){complete=false;break}byEmployee.get(d.employeeId).push(d)}
     const observations=[];
     if(complete)for(const employee of roster.values()){
      const daily=aggregateDailyAttendance({employeeId:employee.id,startDate:coverageStart,endDate:coverageEnd,entries:employee.entries,coverage:byEmployee.get(employee.id)});
      if(daily.status!=='preview'){complete=false;break}observations.push({employeeId:employee.id,days:daily.days});
     }
     if(complete&&!issues.some(i=>!['PTO_DAILY_ALLOCATION_REQUIRED'].includes(i.code))){
      const input={startDate,endDate,sourceRevision,employeeIds:employees.map(e=>e.id),observations},snapshot=preparePayrollSnapshot(input);
      if(snapshot.status==='preview')preview={digest:snapshot.digest,totals:snapshot.manifest.totals,employees:snapshot.manifest.employees.map(e=>({employeeId:e.employeeId,workedMinutes:e.workedMinutes,regularMinutes:e.regularMinutes,overtimeMinutes:e.overtimeMinutes,approvedPtoMinutes:e.approvedPtoMinutes})),csv:exportPayrollPreviewCsv(input).csv};
     }
    }
   }
   if(!preview)issues.push({code:'RECONCILIATION_REQUIRED'});
   const report={schema:'hc.timeclock.payroll-report/1',status:preview?'reconciled-preview':'review',startDate,endDate,coverageStart,coverageEnd,sourceRevision,observedAt:new Date(now()).toISOString(),period:periods[0]??null,employees:rows,issues,roundingPolicy:'weekly-cumulative-nearest-minute-v1',observedTotals:allObserved?{...amount(sum),...minuteAmount(minuteSum)}:null,preview,finalizationAvailable:false};
   assert(Buffer.byteLength(JSON.stringify(report))<=8*1024*1024,'Payroll report exceeds disclosure bound');
   await fence('before-disclosure');
   await client.query('COMMIT');committed=true;
   await fence('after-read');
   return report;
  }finally{try{if(!committed)await client.query('ROLLBACK')}finally{client.release()}}
 }});
}
