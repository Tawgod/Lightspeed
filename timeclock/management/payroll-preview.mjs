// Pure payroll preview. No database, authorization, snapshot finalization, or payroll submission.
// Input must be independently reconciled Timeclock daily net worked minutes, including authorized manual entries.
// No POS attendance source, cutover date, or external timeclock integration.
import {isCanonicalId, isCalendarDate} from './attendance-validation.mjs';
const addDays=(day,n)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const sunday=day=>addDays(day,-new Date(day+'T00:00:00Z').getUTCDay());
const endOfMonth=day=>{const d=new Date(day+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1,0);return d.toISOString().slice(0,10);};
const minutes=v=>Number.isSafeInteger(v)&&v>=0&&v<=1500;
// One weekly allocation algorithm for both exact elapsed review and finalized integer-minute reports.
export function allocatePayrollWorkweek({startDate,endDate,coverageStart,coverageEnd,byDay,zero,weeklyLimit,worked}){
 let total=zero,regularTotal=zero,overtimeTotal=zero,weekWorked=zero;
 const allocations=[];
 for(let d=coverageStart;d<=coverageEnd;d=addDays(d,1)){
  if(d===sunday(d))weekWorked=zero;
  const row=byDay.get(d),value=worked(row),remaining=weeklyLimit-weekWorked,available=remaining>zero?remaining:zero;
  const regular=value<available?value:available,overtime=value-regular;
  weekWorked+=value;
  if(d>=startDate&&d<=endDate){total+=value;regularTotal+=regular;overtimeTotal+=overtime;allocations.push({date:d,worked:value,regular,overtime});}
 }
 return {total,regularTotal,overtimeTotal,allocations};
}
export function previewPayroll({employeeId,startDate,endDate,days}={}) {
  if(!isCanonicalId(employeeId)||!isCalendarDate(startDate)||!isCalendarDate(endDate))throw new TypeError('Invalid employee or dates');
  const startDay=startDate.slice(8), expectedEnd=startDay==='01'?startDate.slice(0,8)+'15':startDay==='16'?endOfMonth(startDate):null;
  if(expectedEnd!==endDate||!Array.isArray(days))throw new TypeError('Expected one semimonthly period');
  const coverageStart=sunday(startDate), coverageEnd=addDays(sunday(endDate),6), byDay=new Map();
  for(const row of days){
    if(!row||row.employeeId!==employeeId||!isCalendarDate(row.date)||row.date<coverageStart||row.date>coverageEnd||byDay.has(row.date))throw new TypeError('Invalid or duplicate daily record');
    // All attendance belongs to the same canonical Timeclock ledger.
    if(Object.hasOwn(row,'source')||!minutes(row.workedMinutes)||!minutes(row.approvedPtoMinutes)||row.reconciled!==true)throw new TypeError('Unreconciled or invalid daily record');
    byDay.set(row.date,row);
  }
  const missing=[];
  for(let d=coverageStart;d<=coverageEnd;d=addDays(d,1))if(!byDay.has(d))missing.push(d);
  if(missing.length)return {status:'incomplete',employeeId,startDate,endDate,coverageStart,coverageEnd,missingDates:missing};
  const a=allocatePayrollWorkweek({startDate,endDate,coverageStart,coverageEnd,byDay,zero:0,weeklyLimit:2400,worked:r=>r.workedMinutes});
  const allocations=a.allocations.map(d=>({date:d.date,workedMinutes:d.worked,regularMinutes:d.regular,overtimeMinutes:d.overtime,approvedPtoMinutes:byDay.get(d.date).approvedPtoMinutes}));
  return {status:'preview',employeeId,startDate,endDate,coverageStart,coverageEnd,workedMinutes:a.total,regularMinutes:a.regularTotal,overtimeMinutes:a.overtimeTotal,approvedPtoMinutes:allocations.reduce((sum,d)=>sum+d.approvedPtoMinutes,0),allocations};
}
