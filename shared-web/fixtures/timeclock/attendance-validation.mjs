// Pure attendance validation; not authentication, database execution, or a mutation.
export function isCanonicalId(value) {
  return typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
}
export function isCalendarDate(value) {
  return typeof value === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
// Accept UTC instants only. Preserve the database's six fractional digits exactly.
export function utcMicros(value) {
  if (typeof value !== 'string') throw new TypeError('Invalid UTC timestamp');
  const m = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,6}))?Z$/.exec(value);
  if (!m || !isCalendarDate(m[1])) throw new TypeError('Invalid UTC timestamp');
  const millis = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`);
  if (!Number.isFinite(millis)) throw new TypeError('Invalid UTC timestamp');
  return BigInt(millis) * 1000n + BigInt((m[5] || '').padEnd(6,'0'));
}
// This validates a closed interval proposal. It cannot prove the current DB is clear.
// Existing authorization, complete employee-scoped lookup, locked recheck, idempotency,
// payroll-lock protection, audit and readback remain mandatory at execution.
export function validateClosedEntry({employeeId, clockIn, clockOut, reason} = {}) {
  if (!isCanonicalId(employeeId)) throw new TypeError('Invalid employee ID');
  const start = utcMicros(clockIn), end = utcMicros(clockOut);
  if (end <= start) throw new TypeError('Clock-out must follow clock-in');
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 1000) throw new TypeError('A correction reason is required (maximum 1000 characters)');
  return Object.freeze({employeeId, clockIn, clockOut, reason:reason.trim()});
}
// Half-open intervals: adjacent entries do not overlap; open punches have no end.
// The existing list must be complete for the employee and observation; this is preview only.
export function overlappingEntryIds(proposed, entries, excludeEntryId) {
  const p = validateClosedEntry(proposed);
  if (!Array.isArray(entries) || (excludeEntryId !== undefined && !isCanonicalId(excludeEntryId))) throw new TypeError('Invalid attendance history');
  const start = utcMicros(p.clockIn), end = utcMicros(p.clockOut), conflicts = [], seen = new Set();
  for (const row of entries) {
    if (!row || !isCanonicalId(row.id) || row.employeeId !== p.employeeId || seen.has(row.id)) throw new TypeError('Invalid or mixed employee attendance history');
    seen.add(row.id);
    const a = utcMicros(row.clockIn), b = row.clockOut === null ? null : utcMicros(row.clockOut);
    if (b !== null && b <= a) throw new TypeError('Invalid historical interval');
    if (row.id !== excludeEntryId && a < end && (b === null || b > start)) conflicts.push(row.id);
  }
  return conflicts;
}
