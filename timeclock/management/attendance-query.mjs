// Unmounted query builder. Caller must enforce current central authorization and scope.
export function buildAttendanceQuery({employeeId, startDate, endDate, limit=100, before}={}) {
  const id = v => typeof v==='string' && /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v)<=9223372036854775807n;
  const date = v => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
  if (!Number.isInteger(limit)||limit<1||limit>200) throw new TypeError('Invalid limit');
  if (employeeId!==undefined&&!id(employeeId)) throw new TypeError('Invalid employee ID');
  if ((startDate!==undefined||endDate!==undefined)&&(!date(startDate)||!date(endDate)||startDate>endDate)) throw new TypeError('Invalid date range');
  const values=[], where=[];
  const bind=v=>{values.push(v);return '$'+values.length;};
  if(employeeId!==undefined) where.push(`te.employee_id = ${bind(employeeId)}::bigint`);
  if(startDate!==undefined){const a=bind(startDate), b=bind(endDate);where.push(`te.clock_in < ((${b}::date + 1)::timestamp AT TIME ZONE 'America/Chicago') AND (te.clock_out IS NULL OR te.clock_out > (${a}::date::timestamp AT TIME ZONE 'America/Chicago'))`);}
  if(before!==undefined){if(!before||!id(before.id)||typeof before.clockIn!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(before.clockIn)||!Number.isFinite(Date.parse(before.clockIn))) throw new TypeError('Invalid cursor');where.push(`(te.clock_in, te.id) < (${bind(before.clockIn)}::timestamptz, ${bind(before.id)}::bigint)`);}
  const cap=bind(limit);
  return {text:`SELECT te.id::text AS id, te.employee_id::text AS employee_id, e.name AS employee_name, te.clock_in, te.clock_out, te.break_minutes, te.status, te.needs_review FROM time_entries te JOIN employees e ON e.id=te.employee_id ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY te.clock_in DESC, te.id DESC LIMIT ${cap}::integer`,values};
}
