// Unmounted query builder. Caller must enforce current central authorization and scope.
import {isCanonicalId as id, isCalendarDate as date, utcMicros} from './attendance-validation.mjs';
export function buildAttendanceQuery({employeeId, startDate, endDate, limit=100, before}={}) {
  if (!Number.isInteger(limit)||limit<1||limit>200) throw new TypeError('Invalid limit');
  if (employeeId!==undefined&&!id(employeeId)) throw new TypeError('Invalid employee ID');
  if ((startDate!==undefined||endDate!==undefined)&&(!date(startDate)||!date(endDate)||startDate>endDate)) throw new TypeError('Invalid date range');
  const values=[], where=[];
  const bind=v=>{values.push(v);return '$'+values.length;};
  if(employeeId!==undefined) where.push(`te.employee_id = ${bind(employeeId)}::bigint`);
  if(startDate!==undefined){const a=bind(startDate), b=bind(endDate);where.push(`te.clock_in < ((${b}::date + 1)::timestamp AT TIME ZONE 'America/Chicago') AND (te.clock_out IS NULL OR te.clock_out > (${a}::date::timestamp AT TIME ZONE 'America/Chicago'))`);}
  if(before!==undefined){
    if(!before||!id(before.id)) throw new TypeError('Invalid cursor');
    utcMicros(before.clockIn);
    where.push(`(te.clock_in, te.id) < (${bind(before.clockIn)}::timestamptz, ${bind(before.id)}::bigint)`);
  }
  const cap=bind(limit);
  return {text:`SELECT te.id::text AS id, te.employee_id::text AS employee_id, e.name AS employee_name, te.clock_in, te.clock_out, to_char(te.clock_in AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_clock_in, te.break_minutes, te.status, te.needs_review FROM time_entries te JOIN employees e ON e.id=te.employee_id ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY te.clock_in DESC, te.id DESC LIMIT ${cap}::integer`,values};
}
