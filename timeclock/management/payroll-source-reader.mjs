// Test-only locked whole-period attendance reader, not an authority or PTO balance provider.
// Caller must independently admit the complete roster, reconciliation and external PTO observations.
import {isCanonicalId} from './attendance-validation.mjs';
import {previewPayroll} from './payroll-preview.mjs';
import {aggregateDailyAttendance} from './daily-attendance.mjs';
import {preparePayrollSnapshot} from './payroll-snapshot.mjs';
const exact=(v,keys)=>v&&typeof v==='object'&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const revision=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const stamp=column=>`to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
// The scope is the WHOLE pay period, including former employees. Host fence must authorize
// the whole query universe before reading and prove all writers share the same lock.
export function createLockedPayrollInputReader({enabled=false,environment,verifyLockedAuthority,readReconciledCoverage,maxEntries=20000}={}){
 if(enabled!==true||environment!=='test'||typeof verifyLockedAuthority!=='function'||typeof readReconciledCoverage!=='function'||!Number.isSafeInteger(maxEntries)||maxEntries<1||maxEntries>20000)return null;
 return async function readLockedPayrollInput({client,admittedContext,decision}={}){
  if(typeof client?.query!=='function'||!admittedContext||decision?.effect!=='payroll-initial-finalize'||!revision(decision.sourceRevision))throw Error('Locked payroll input unavailable');
  const {startDate,endDate,sourceRevision}=decision;
  const {coverageStart,coverageEnd}=previewPayroll({employeeId:'1',startDate,endDate,days:[]});
  const fence=async phase=>{if(await verifyLockedAuthority({client,admittedContext,decision,phase,coverageStart,coverageEnd})!==true)throw Error('Whole-period payroll source authority unavailable');};
  await fence('before-source');
  const evidence=structuredClone(await readReconciledCoverage({client,admittedContext,decision,coverageStart,coverageEnd}));
  if(!exact(evidence,['sourceRevision','employeeIds','coverage'])||evidence.sourceRevision!==sourceRevision||!Array.isArray(evidence.employeeIds)||evidence.employeeIds.length<1||evidence.employeeIds.length>1000||evidence.employeeIds.some(id=>!isCanonicalId(id))||new Set(evidence.employeeIds).size!==evidence.employeeIds.length||!Array.isArray(evidence.coverage)||evidence.coverage.length>42000)throw Error('Payroll reconciliation or roster unavailable');
  const roster=new Map(evidence.employeeIds.map(id=>[id,{entries:[],coverage:[]}]));
  for(const d of evidence.coverage){if(!exact(d,['employeeId','date','approvedPtoMinutes','reconciled'])||!roster.has(d.employeeId))throw Error('Unreconciled employee or coverage');roster.get(d.employeeId).coverage.push(d);}
  await fence('before-ledger-read');
  // No employee status filter. A punch for any employee outside the reconciled roster
  // must block whole-period finalization, never be silently omitted. Limit + 1 detects truncation.
  const r=await client.query(`SELECT id::text AS id,employee_id::text AS "employeeId",${stamp('clock_in')} AS "clockIn",${stamp('clock_out')} AS "clockOut",break_minutes AS "breakMinutes",needs_review AS "needsReview" FROM time_entries WHERE clock_in < (($2::date+1)::timestamp AT TIME ZONE 'America/Chicago') AND (clock_out IS NULL OR clock_out > ($1::date::timestamp AT TIME ZONE 'America/Chicago')) ORDER BY employee_id,clock_in,id LIMIT $3::integer`,[coverageStart,coverageEnd,maxEntries+1]);
  if(!Array.isArray(r?.rows)||r.rowCount!==r.rows.length||r.rows.length>maxEntries)throw Error('Payroll ledger incomplete or exceeds bound');
  const seen=new Set();for(const row of r.rows){if(!exact(row,['id','employeeId','clockIn','clockOut','breakMinutes','needsReview'])||!isCanonicalId(row.id)||seen.has(row.id)||!roster.has(row.employeeId))throw Error('Payroll ledger includes duplicate or unadmitted employee');seen.add(row.id);roster.get(row.employeeId).entries.push(row);}
  const observations=[];
  for(const [employeeId,rows] of roster){const daily=aggregateDailyAttendance({employeeId,startDate:coverageStart,endDate:coverageEnd,...rows});if(daily.status!=='preview')throw Error('Payroll attendance or coverage incomplete');observations.push({employeeId,days:daily.days});}
  const input={startDate,endDate,sourceRevision,employeeIds:[...roster.keys()],observations};
  if(preparePayrollSnapshot(input).status!=='preview')throw Error('Payroll snapshot incomplete');
  await fence('after-ledger-read');
  return input;
 };
}
