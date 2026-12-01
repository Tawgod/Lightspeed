// Unmounted, read-only preflight for a future centrally authorized historical-entry transaction.
// The observation is advisory: execute again under the common writer/period lock at save.
import {validateClosedEntry,utcMicros} from './attendance-validation.mjs';
const minute=60000000n;
export function buildHistoricalEntryPreflight(input,{observedAt}={}) {
  const proposal=validateClosedEntry(input);
  const start=utcMicros(proposal.clockIn),end=utcMicros(proposal.clockOut),observed=utcMicros(observedAt);
  const breakMinutes=input.breakMinutes??0;
  if(end>observed||!Number.isSafeInteger(breakMinutes)||breakMinutes<0||BigInt(breakMinutes)*minute>end-start)throw new TypeError('Invalid historical interval or unpaid break');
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
  return {proposal:Object.freeze({...proposal,breakMinutes}),query:{text,values:[proposal.employeeId,proposal.clockIn,proposal.clockOut]}};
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
