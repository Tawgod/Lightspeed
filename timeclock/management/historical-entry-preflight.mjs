// Unmounted, read-only preflight for a future centrally authorized historical-entry transaction.
// The observation is advisory: execute again under the common writer/period lock at save.
import {validateClosedEntry,utcMicros,isCanonicalId} from './attendance-validation.mjs';
const minute=60000000n;
function validateHistoricalProposal(input,observedAt) {
  const proposal=validateClosedEntry(input);
  const start=utcMicros(proposal.clockIn),end=utcMicros(proposal.clockOut),observed=utcMicros(observedAt);
  const breakMinutes=input.breakMinutes??0;
  if(end>observed||!Number.isSafeInteger(breakMinutes)||breakMinutes<0||BigInt(breakMinutes)*minute>end-start)throw new TypeError('Invalid historical interval or unpaid break');
  return Object.freeze({...proposal,breakMinutes});
}
export function buildHistoricalEntryPreflight(input,{observedAt}={}) {
  const proposal=validateHistoricalProposal(input,observedAt);
  // Conservative lock rule: a punch anywhere in a locked period's intersecting workweeks
  // can affect overtime attribution. End is exclusive, including at Central midnight.
  const text=`WITH target AS (
  SELECT id,active FROM employees WHERE id=$1::bigint
), bounds AS (
  SELECT $2::timestamptz AS start_at,$3::timestamptz AS end_at
)
SELECT EXISTS(SELECT 1 FROM target) AS employee_exists,
       EXISTS(SELECT 1 FROM target WHERE active IS TRUE) AS employee_active,
       EXISTS(SELECT 1 FROM time_entries te CROSS JOIN bounds b
         WHERE te.employee_id=$1::bigint AND te.clock_in<b.end_at
         AND (te.clock_out IS NULL OR te.clock_out>b.start_at)) AS overlaps,
       EXISTS(SELECT 1 FROM pay_periods p CROSS JOIN bounds b
         WHERE p.locked_at IS NOT NULL
         AND b.start_at<(((p.end_date+(7-EXTRACT(DOW FROM p.end_date)::int))::timestamp) AT TIME ZONE 'America/Chicago')
         AND b.end_at>(((p.start_date-EXTRACT(DOW FROM p.start_date)::int)::timestamp) AT TIME ZONE 'America/Chicago')) AS payroll_locked`;
  return {proposal,query:{text,values:[proposal.employeeId,proposal.clockIn,proposal.clockOut]}};
}
export function interpretHistoricalEntryPreflight(result) {
  const keys=['employee_exists','employee_active','overlaps','payroll_locked'];
  const row=result?.rows?.[0];
  if(result?.rowCount!==1||!Array.isArray(result.rows)||result.rows.length!==1||!row||Object.keys(row).length!==keys.length||!keys.every(k=>Object.hasOwn(row,k)&&typeof row[k]==='boolean')||(!row.employee_exists&&row.employee_active))return {status:'unavailable'};
  const issues=[];
  if(!row.employee_exists)issues.push('EMPLOYEE_MISSING');
  else if(!row.employee_active)issues.push('EMPLOYEE_INACTIVE_REVIEW');
  if(row.overlaps)issues.push('OVERLAP');
  if(row.payroll_locked)issues.push('PAYROLL_LOCKED');
  // A clear preview never grants write authority or demonstrates serialization.
  return issues.length?{status:'blocked',issues}:{status:'preview'};
}

// Closed historical corrections only. The server supplies current authorized employee scope;
// expectedUpdatedAt is an optimistic concurrency token, never authority.
// Old and new intervals both affect the payroll lock check; exclude only the exact scoped row.
export function buildHistoricalCorrectionPreflight(input,{observedAt,entryId,expectedUpdatedAt}={}) {
  const proposal=validateHistoricalProposal(input,observedAt);
  if(!isCanonicalId(entryId))throw new TypeError('Invalid correction entry ID');
  utcMicros(expectedUpdatedAt);
  const text=`WITH target AS (
  SELECT id,active FROM employees WHERE id=$1::bigint
), original AS (
  SELECT id,clock_in,clock_out,updated_at FROM time_entries
  WHERE id=$4::bigint AND employee_id=$1::bigint
), bounds AS (
  SELECT $2::timestamptz AS start_at,$3::timestamptz AS end_at
), affected AS (
  SELECT start_at,end_at FROM bounds
  UNION ALL
  SELECT clock_in,clock_out FROM original WHERE clock_out IS NOT NULL AND clock_out>clock_in
)
SELECT EXISTS(SELECT 1 FROM target) AS employee_exists,
       EXISTS(SELECT 1 FROM target WHERE active IS TRUE) AS employee_active,
       EXISTS(SELECT 1 FROM original) AS entry_exists,
       EXISTS(SELECT 1 FROM original WHERE updated_at=$5::timestamptz) AS entry_current,
       EXISTS(SELECT 1 FROM original WHERE clock_out IS NOT NULL AND clock_out>clock_in) AS entry_closed,
       EXISTS(SELECT 1 FROM time_entries te CROSS JOIN bounds b
         WHERE te.employee_id=$1::bigint AND te.id<>$4::bigint AND te.clock_in<b.end_at
         AND (te.clock_out IS NULL OR te.clock_out>b.start_at)) AS overlaps,
       EXISTS(SELECT 1 FROM pay_periods p CROSS JOIN affected b
         WHERE p.locked_at IS NOT NULL
         AND b.start_at<(((p.end_date+(7-EXTRACT(DOW FROM p.end_date)::int))::timestamp) AT TIME ZONE 'America/Chicago')
         AND b.end_at>(((p.start_date-EXTRACT(DOW FROM p.start_date)::int)::timestamp) AT TIME ZONE 'America/Chicago')) AS payroll_locked`;
  return {proposal,entryId,expectedUpdatedAt,query:{text,values:[proposal.employeeId,proposal.clockIn,proposal.clockOut,entryId,expectedUpdatedAt]}};
}
export function interpretHistoricalCorrectionPreflight(result) {
  const keys=['employee_exists','employee_active','entry_exists','entry_current','entry_closed','overlaps','payroll_locked'];
  const row=result?.rows?.[0];
  if(result?.rowCount!==1||!Array.isArray(result.rows)||result.rows.length!==1||!row||Object.keys(row).length!==keys.length||!keys.every(k=>Object.hasOwn(row,k)&&typeof row[k]==='boolean')||(!row.employee_exists&&(row.employee_active||row.entry_exists))||(!row.entry_exists&&(row.entry_current||row.entry_closed)))return {status:'unavailable'};
  const issues=[];
  if(!row.employee_exists)issues.push('EMPLOYEE_MISSING');
  else if(!row.employee_active)issues.push('EMPLOYEE_INACTIVE_REVIEW');
  if(!row.entry_exists)issues.push('ENTRY_MISSING');
  else {if(!row.entry_current)issues.push('ENTRY_CHANGED');if(!row.entry_closed)issues.push('ENTRY_NOT_CLOSED');}
  if(row.overlaps)issues.push('OVERLAP');
  if(row.payroll_locked)issues.push('PAYROLL_LOCKED');
  return issues.length?{status:'blocked',issues}:{status:'preview'};
}
