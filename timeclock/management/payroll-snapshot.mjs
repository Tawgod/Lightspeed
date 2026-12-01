// Pure snapshot candidate. No finalization, permission, database lock, or persistence.
import {createHash} from 'node:crypto';
import {isCanonicalId,isCalendarDate} from './attendance-validation.mjs';
import {previewPayroll} from './payroll-preview.mjs';
const compareId=(a,b)=>a.length-b.length||(a<b?-1:a>b?1:0);
const freeze=x=>{if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;};
const revision=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
export function preparePayrollSnapshot({startDate,endDate,sourceRevision,employeeIds,observations}={}){
  if(!isCalendarDate(startDate)||!isCalendarDate(endDate)||!revision(sourceRevision)||!Array.isArray(employeeIds)||employeeIds.length===0||employeeIds.length>1000||employeeIds.some(id=>!isCanonicalId(id))||new Set(employeeIds).size!==employeeIds.length||!Array.isArray(observations))throw new TypeError('Invalid payroll snapshot input');
  const roster=[...employeeIds].sort(compareId),expected=new Set(roster),byEmployee=new Map();
  for(const row of observations){
    if(!row||!expected.has(row.employeeId)||byEmployee.has(row.employeeId)||!Array.isArray(row.days)||row.days.length>42)throw new TypeError('Invalid employee observation');
    byEmployee.set(row.employeeId,row.days);
  }
  const issues=[],employees=[];
  for(const employeeId of roster){
    const days=byEmployee.get(employeeId);
    // Validate period even when employee data is missing.
    const result=previewPayroll({employeeId,startDate,endDate,days:days??[]});
    if(result.status!=='preview'){
      issues.push({employeeId,code:days?'MISSING_DATES':'MISSING_EMPLOYEE',missingDates:result.missingDates});continue;
    }
    const coverage=[...days].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0).map(d=>({date:d.date,workedMinutes:d.workedMinutes,approvedPtoMinutes:d.approvedPtoMinutes}));
    employees.push({employeeId,coverageStart:result.coverageStart,coverageEnd:result.coverageEnd,coverage,workedMinutes:result.workedMinutes,regularMinutes:result.regularMinutes,overtimeMinutes:result.overtimeMinutes,approvedPtoMinutes:result.approvedPtoMinutes,allocations:result.allocations});
  }
  if(issues.length)return freeze({status:'incomplete',issues});
  const totals={workedMinutes:0,regularMinutes:0,overtimeMinutes:0,approvedPtoMinutes:0};
  for(const e of employees)for(const field of Object.keys(totals))totals[field]+=e[field];
  const manifest={schema:'timeclock-payroll-preview-v1',sourceRevision,startDate,endDate,timeZone:'America/Chicago',employees,totals};
  const digest=createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  return freeze({status:'preview',manifest,digest});
}
// Neutral report in exact integer minutes, not a Payroll4Free import format.
// Export a newly recomputed candidate, never trust a supplied manifest or digest.
export function exportPayrollPreviewCsv(input){
  const snapshot=preparePayrollSnapshot(input);
  if(snapshot.status!=='preview')return snapshot;
  const {startDate,endDate,employees}=snapshot.manifest;
  const header='employee_id,period_start,period_end,worked_minutes,regular_minutes,overtime_minutes,approved_pto_minutes';
  const rows=employees.map(e=>[e.employeeId,startDate,endDate,e.workedMinutes,e.regularMinutes,e.overtimeMinutes,e.approvedPtoMinutes].join(','));
  return freeze({status:'preview',digest:snapshot.digest,csv:[header,...rows].join('\r\n')+'\r\n'});
}
