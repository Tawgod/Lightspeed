// Unmounted/test-only finalized payroll export. Uses existing Security host disclosure
// checks and existing snapshot calculator; never recomputes from subsequently edited attendance.
import {createHash} from 'node:crypto';
import {isCanonicalId,isCalendarDate} from './attendance-validation.mjs';
import {preparePayrollSnapshot,exportPayrollPreviewCsv} from './payroll-snapshot.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(v,keys)=>v&&typeof v==='object'&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
// Verify both exact canonical bytes and arithmetic from the recorded daily coverage.
// A digest alone does not establish authenticity; the trusted read and authority still matter.
export function verifyFinalizedPayrollManifest({manifestText,expectedDigest,startDate,endDate,sourceRevision}={}){
 if(typeof manifestText!=='string'||Buffer.byteLength(manifestText)>12000000||!digest(expectedDigest)||hash(manifestText)!==expectedDigest)throw Error('Finalized payroll digest mismatch');
 const m=JSON.parse(manifestText);
 if(m?.schema!=='timeclock-payroll-preview-v1'||m.startDate!==startDate||m.endDate!==endDate||m.sourceRevision!==sourceRevision||!Array.isArray(m.employees))throw Error('Finalized payroll metadata mismatch');
 const input={startDate,endDate,sourceRevision,employeeIds:m.employees.map(e=>e.employeeId),observations:m.employees.map(e=>({employeeId:e.employeeId,days:e.coverage.map(d=>({employeeId:e.employeeId,date:d.date,workedMinutes:d.workedMinutes,approvedPtoMinutes:d.approvedPtoMinutes,reconciled:true}))}))};
 const computed=preparePayrollSnapshot(input);
 if(computed.status!=='preview'||computed.digest!==expectedDigest||JSON.stringify(computed.manifest)!==manifestText)throw Error('Finalized payroll content mismatch');
 return exportPayrollPreviewCsv(input).csv;
}
export function createFinalizedPayrollExporter({enabled=false,environment,verifyAuthority}={}){
 if(enabled!==true||environment!=='test'||typeof verifyAuthority!=='function')return null;
 return Object.freeze({async read(client,{periodId,expectedDigest,admittedContext}={}){
  if(typeof client?.query!=='function'||!isCanonicalId(periodId)||!digest(expectedDigest)||!admittedContext)throw Error('Finalized export unavailable');
  const decision=Object.freeze({effect:'payroll-finalized-export',periodId,expectedDigest});
  const fence=async phase=>{if(await verifyAuthority({client,admittedContext,decision,phase})!==true)throw Error('Finalized export authority unavailable');};
  await fence('before-read');
  const r=await client.query(`SELECT s.period_id::text AS "periodId",p.start_date::text AS "startDate",p.end_date::text AS "endDate",s.source_revision AS "sourceRevision",s.digest,s.manifest_text AS "manifestText" FROM timeclock_payroll_snapshots s JOIN pay_periods p ON p.id=s.period_id WHERE s.period_id=$1::bigint AND s.digest=$2 AND p.locked_at IS NOT NULL AND p.locked_at=s.finalized_at AND p.locked_by=s.finalized_by`,[periodId,expectedDigest]);
  const row=r?.rowCount===1&&r.rows?.length===1?r.rows[0]:null;
  if(!exact(row,['periodId','startDate','endDate','sourceRevision','digest','manifestText'])||row.periodId!==periodId||row.digest!==expectedDigest||!isCalendarDate(row.startDate)||!isCalendarDate(row.endDate))throw Error('Finalized payroll not verified');
  const csv=verifyFinalizedPayrollManifest({...row,expectedDigest});
  await fence('before-disclosure');
  return Object.freeze({status:'finalized',periodId,digest:expectedDigest,csv});
 }});
}
