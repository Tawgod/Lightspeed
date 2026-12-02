// Fictional-only business model. No network, login, storage, database, or live authority.
import {isCalendarDate,utcMicros} from './attendance-validation.mjs';
import {centralInstant} from './manual-entry-preview.mjs';
import {previewManualEntryAmPm,formatAttendanceTime} from './attendance-display.mjs';
import {aggregateDailyAttendance} from './daily-attendance.mjs';
import {previewPayroll} from './payroll-preview.mjs';
export const demoToday='2027-01-22',demoNow='2027-01-22T20:00:00.000Z';
export const demoEmployees=Object.freeze([{id:'42',name:'Alex Demo'},{id:'43',name:'Jordan Demo'}].map(Object.freeze));
const advance=d=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+1);return x.toISOString().slice(0,10);};
const known=id=>{if(!demoEmployees.some(e=>e.id===id))throw Error('Unknown demo employee');return id;};
const dateRange=(a,b)=>{if(!isCalendarDate(a)||!isCalendarDate(b)||a>b)throw Error('Invalid date range');return [utcMicros(centralInstant(a,'00:00')),utcMicros(centralInstant(advance(b),'00:00'))];};
export function createTimeclockDemo(){
 let seq=100,revision=0,entries=[],audit=[],requests=[];
 const seed=(employeeId,date,start,end,breakMinutes=0,needsReview=false)=>entries.push({id:String(++seq),employeeId,clockIn:centralInstant(date,start),clockOut:end?centralInstant(date,end):null,breakMinutes,needsReview,reason:'Fictional seed',revision:0});
 for(const d of [3,4,5,6,7,8,11,12,13,14,15,18,19,20,21])seed('42','2027-01-'+String(d).padStart(2,'0'),'09:00','17:30',30);
 for(const d of [4,6,8,11,13,15,18,20])seed('43','2027-01-'+String(d).padStart(2,'0'),'10:00','16:00',0,d===20);
 seed('42',demoToday,'09:00',null);
 const history=(employeeId,start,end)=>{if(employeeId!==null)known(employeeId);const [lo,hi]=dateRange(start,end);return structuredClone(entries.filter(e=>(employeeId===null||e.employeeId===employeeId)&&utcMicros(e.clockIn)<hi&&(e.clockOut===null||utcMicros(e.clockOut)>lo)).sort((a,b)=>b.clockIn.localeCompare(a.clockIn)));};
 function prepare(input,entryId){known(input.employeeId);const old=entryId?entries.find(e=>e.id===entryId):null;if(entryId&&(!old||old.employeeId!==input.employeeId||old.clockOut===null))throw Error('Only an existing closed entry for this employee can be corrected');const result=previewManualEntryAmPm(input,entries.filter(e=>e.employeeId===input.employeeId),entryId);if(utcMicros(result.proposal.clockOut)>utcMicros(demoNow))throw Error('Historical entry cannot end after demo now');return {...result,entryId:entryId??null,revision};}
 function save(input,entryId,expectedRevision){if(expectedRevision!==revision)throw Error('Demo ledger changed; review again');const p=prepare(input,entryId);if(p.status!=='preview')throw Error('Overlapping attendance');const old=entryId?entries.find(e=>e.id===entryId):null;const row={...p.proposal,id:entryId??String(++seq),needsReview:false,revision:++revision};entries=entries.filter(e=>e.id!==row.id).concat(row);audit.push({action:old?'CORRECTION':'ADD',entryId:row.id,reason:row.reason,before:old??null,after:row});return structuredClone(row);}
 function report(startDate,endDate,employeeId=null){const ids=employeeId===null?demoEmployees.map(e=>e.id):[known(employeeId)];const reports=[],issues=[];for(const id of ids){const base=previewPayroll({employeeId:id,startDate,endDate,days:[]});const coverage=[];for(let d=base.coverageStart;d<=base.coverageEnd;d=advance(d))if(d<'2027-01-22'&&d>='2026-12-27')coverage.push({employeeId:id,date:d,reconciled:true,approvedPtoMinutes:id==='43'&&d==='2027-01-08'?120:0});const result=aggregateDailyAttendance({employeeId:id,startDate:base.coverageStart,endDate:base.coverageEnd,entries:entries.filter(e=>e.employeeId===id),coverage});if(result.status!=='preview'){issues.push({employeeId:id,missingDates:result.missingDates,issues:result.issues});continue;}reports.push(previewPayroll({employeeId:id,startDate,endDate,days:result.days}));}return issues.length?{status:'incomplete',issues}:{status:'preview',reports};}
 function csv(start,end,employeeId=null){const r=report(start,end,employeeId);if(r.status!=='preview')throw Error('Payroll incomplete; export blocked');return ['employee_id,period_start,period_end,worked_minutes,regular_minutes,overtime_minutes,approved_pto_minutes',...r.reports.map(e=>[e.employeeId,start,end,e.workedMinutes,e.regularMinutes,e.overtimeMinutes,e.approvedPtoMinutes].join(','))].join('\r\n')+'\r\n';}
 function employeeView(id,start,end){known(id);const rows=history(id,start,end),open=entries.find(e=>e.employeeId===id&&e.clockOut===null);return {rows,open:structuredClone(open??null),closedMinutes:rows.filter(e=>e.clockOut!==null).reduce((n,e)=>n+Number((utcMicros(e.clockOut)-utcMicros(e.clockIn))/60000000n)-e.breakMinutes,0),openMinutes:open?Number((utcMicros(demoNow)-utcMicros(open.clockIn))/60000000n):0};}
 function flag(id,entryId,reason){known(id);if(!entries.some(e=>e.id===entryId&&e.employeeId===id)||typeof reason!=='string'||!reason.trim()||reason.trim().length>1000)throw Error('Select your own entry and provide a reason');requests.push({employeeId:id,entryId,reason:reason.trim(),status:'pending'});return true;}
 return Object.freeze({history,prepare,save,report,csv,employeeView,flag,audit:()=>structuredClone(audit),requests:()=>structuredClone(requests)});
}
export const displayPunch=instant=>instant===null?'Open':formatAttendanceTime(instant);
