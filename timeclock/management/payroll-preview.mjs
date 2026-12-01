// Pure payroll preview. No database, authorization, snapshot finalization, or payroll submission.
// Input must be independently reconciled Timeclock daily net worked minutes, including authorized manual entries.
// No POS attendance source, cutover date, or external timeclock integration.
import {isCanonicalId, isCalendarDate} from './attendance-validation.mjs';
const addDays=(day,n)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const sunday=day=>addDays(day,-new Date(day+'T00:00:00Z').getUTCDay());
const endOfMonth=day=>{const d=new Date(day+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1,0);return d.toISOString().slice(0,10);};
const minutes=v=>Number.isSafeInteger(v)&&v>=0&&v<=1500;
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
  let workedMinutes=0,regularMinutes=0,overtimeMinutes=0,approvedPtoMinutes=0,weekWorked=0;
  const allocations=[];
  for(let d=coverageStart;d<=coverageEnd;d=addDays(d,1)){
    if(d===sunday(d))weekWorked=0;
    const row=byDay.get(d), regular=Math.min(row.workedMinutes,Math.max(0,2400-weekWorked)), overtime=row.workedMinutes-regular;
    weekWorked+=row.workedMinutes;
    if(d>=startDate&&d<=endDate){workedMinutes+=row.workedMinutes;regularMinutes+=regular;overtimeMinutes+=overtime;approvedPtoMinutes+=row.approvedPtoMinutes;allocations.push({date:d,workedMinutes:row.workedMinutes,regularMinutes:regular,overtimeMinutes:overtime,approvedPtoMinutes:row.approvedPtoMinutes});}
  }
  return {status:'preview',employeeId,startDate,endDate,coverageStart,coverageEnd,workedMinutes,regularMinutes,overtimeMinutes,approvedPtoMinutes,allocations};
}
