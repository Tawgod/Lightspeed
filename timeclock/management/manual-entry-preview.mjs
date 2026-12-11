// Isolated proposal preparation only. No authorization, persistence or mutation.
import {isCalendarDate, utcMicros, validateClosedEntry, overlappingEntryIds} from './attendance-validation.mjs';
const zone = 'America/Chicago';
const formatter = new Intl.DateTimeFormat('en-CA', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function wall(instant) {
  const p = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(({type,value})=>[type,value]));
  return `${p.year.padStart(4,'0')}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}
// Find actual UTC instants for a Central wall minute. Never silently normalize a DST gap.
export function centralInstant(date,time,choice) {
  if(!isCalendarDate(date)||!/^\d{2}:\d{2}$/.test(time)||typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw new TypeError('Invalid date or time');
  if(choice!==undefined&&choice!=='earlier'&&choice!=='later')throw new TypeError('Invalid time choice');
  const desired=`${date}T${time}:00`, naive=Date.parse(desired+'Z');
  const offsets=new Set();
  for(let h=-36;h<=36;h+=6){const instant=naive+h*3600000;offsets.add(Date.parse(wall(instant)+'Z')-instant);}
  const candidates=[...offsets].map(offset=>naive-offset).filter(instant=>wall(instant)===desired).sort((a,b)=>a-b);
  if(!candidates.length)throw new RangeError('This local time does not exist (daylight-saving transition)');
  if(candidates.length>1&&!choice)throw new RangeError('This local time occurs twice; choose earlier or later');
  if(candidates.length===1&&choice!==undefined)throw new RangeError('Earlier/later choice is only valid for an ambiguous time');
  return new Date(choice==='later'?candidates.at(-1):candidates[0]).toISOString();
}
export function previewManualEntry({employeeId,startDate,startTime,endDate,endTime,startChoice,endChoice,unpaidBreakMinutes=0,reason}={},employeeEntries=[],excludeEntryId) {
  const clockIn=centralInstant(startDate,startTime,startChoice),clockOut=centralInstant(endDate,endTime,endChoice);
  const proposal=validateClosedEntry({employeeId,clockIn,clockOut,reason});
  const elapsedMinutes=Number((utcMicros(clockOut)-utcMicros(clockIn))/60000000n);
  if(!Number.isSafeInteger(unpaidBreakMinutes)||unpaidBreakMinutes<0||unpaidBreakMinutes>elapsedMinutes)throw new TypeError('Invalid unpaid break minutes');
  const conflicts=overlappingEntryIds(proposal,employeeEntries,excludeEntryId);
  return {status:conflicts.length?'conflict':'preview',proposal:{...proposal,breakMinutes:unpaidBreakMinutes},elapsedMinutes,workedMinutes:elapsedMinutes-unpaidBreakMinutes,conflicts};
}
