// Employee-facing presentation only; UTC instants remain the persistence contract.
import {utcMicros} from './attendance-validation.mjs';
import {previewManualEntry} from './manual-entry-preview.mjs';
export function parseAmPm(value) {
  const m = typeof value === 'string' && /^(0?[1-9]|1[0-2]):([0-5][0-9]) (AM|PM)$/i.exec(value.trim());
  if (!m) throw new TypeError('Enter a time like 9:00 AM or 5:30 PM');
  const hour = Number(m[1]) % 12 + (m[3].toUpperCase() === 'PM' ? 12 : 0);
  return String(hour).padStart(2,'0') + ':' + m[2];
}
const central = new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'});
export function formatAttendanceTime(instant) {
  utcMicros(instant);
  return central.format(new Date(instant));
}
export function previewManualEntryAmPm(input, rows, excludeEntryId) {
  return previewManualEntry({...input,startTime:parseAmPm(input?.startTime),endTime:parseAmPm(input?.endTime)},rows,excludeEntryId);
}
