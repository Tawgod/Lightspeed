// Pure attendance validation; not authentication, database execution, or a mutation.
function isCanonicalId(value) {
  return typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
}
function isCalendarDate(value) {
  return typeof value === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
// Accept UTC instants only. Preserve the database's six fractional digits exactly.
function utcMicros(value) {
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
function validateClosedEntry({employeeId, clockIn, clockOut, reason} = {}) {
  if (!isCanonicalId(employeeId)) throw new TypeError('Invalid employee ID');
  const start = utcMicros(clockIn), end = utcMicros(clockOut);
  if (end <= start) throw new TypeError('Clock-out must follow clock-in');
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 1000) throw new TypeError('A correction reason is required (maximum 1000 characters)');
  return Object.freeze({employeeId, clockIn, clockOut, reason:reason.trim()});
}
// Half-open intervals: adjacent entries do not overlap; open punches have no end.
// The existing list must be complete for the employee and observation; this is preview only.
function overlappingEntryIds(proposed, entries, excludeEntryId) {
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

// Isolated proposal preparation only. No authorization, persistence or mutation.
const zone = 'America/Chicago';
const formatter = new Intl.DateTimeFormat('en-CA', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function wall(instant) {
  const p = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(({type,value})=>[type,value]));
  return `${p.year.padStart(4,'0')}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}
// Find actual UTC instants for a Central wall minute. Never silently normalize a DST gap.
function centralInstant(date,time,choice) {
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
function previewManualEntry({employeeId,startDate,startTime,endDate,endTime,startChoice,endChoice,unpaidBreakMinutes=0,reason}={},employeeEntries=[],excludeEntryId) {
  const clockIn=centralInstant(startDate,startTime,startChoice),clockOut=centralInstant(endDate,endTime,endChoice);
  const proposal=validateClosedEntry({employeeId,clockIn,clockOut,reason});
  const elapsedMinutes=Number((utcMicros(clockOut)-utcMicros(clockIn))/60000000n);
  if(!Number.isSafeInteger(unpaidBreakMinutes)||unpaidBreakMinutes<0||unpaidBreakMinutes>elapsedMinutes)throw new TypeError('Invalid unpaid break minutes');
  const conflicts=overlappingEntryIds(proposal,employeeEntries,excludeEntryId);
  return {status:conflicts.length?'conflict':'preview',proposal:{...proposal,breakMinutes:unpaidBreakMinutes},elapsedMinutes,workedMinutes:elapsedMinutes-unpaidBreakMinutes,conflicts};
}

// Employee-facing presentation only; UTC instants remain the persistence contract.
function parseAmPm(value) {
  const m = typeof value === 'string' && /^(0?[1-9]|1[0-2]):([0-5][0-9]) (AM|PM)$/i.exec(value.trim());
  if (!m) throw new TypeError('Enter a time like 9:00 AM or 5:30 PM');
  const hour = Number(m[1]) % 12 + (m[3].toUpperCase() === 'PM' ? 12 : 0);
  return String(hour).padStart(2,'0') + ':' + m[2];
}
const central = new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'});
function formatAttendanceTime(instant) {
  utcMicros(instant);
  return central.format(new Date(instant));
}
function previewManualEntryAmPm(input, rows, excludeEntryId) {
  return previewManualEntry({...input,startTime:parseAmPm(input?.startTime),endTime:parseAmPm(input?.endTime)},rows,excludeEntryId);
}

// Pure aggregation of a complete, reconciled, employee-scoped observation.
// No database access or authority; explicit coverage must be verified by the server.
const minute=60000000n;
const next=d=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+1);return x.toISOString().slice(0,10);};
function aggregateDailyAttendance({employeeId,startDate,endDate,entries,coverage}={}) {
  if(!isCanonicalId(employeeId)||!isCalendarDate(startDate)||!isCalendarDate(endDate)||endDate<startDate||!Array.isArray(entries)||!Array.isArray(coverage))throw new TypeError('Invalid attendance observation');
  const days=new Map();
  for(let d=startDate;d<=endDate;d=next(d)){
    if(days.size>=62)throw new TypeError('Observation exceeds 62 days');
    days.set(d,{start:utcMicros(centralInstant(d,'00:00')),end:utcMicros(centralInstant(next(d),'00:00')),worked:0n});
  }
  const observed=new Map();
  for(const row of coverage){
    if(!row||row.employeeId!==employeeId||!days.has(row.date)||observed.has(row.date)||row.reconciled!==true||!Number.isSafeInteger(row.approvedPtoMinutes)||row.approvedPtoMinutes<0||row.approvedPtoMinutes>1500)throw new TypeError('Invalid daily coverage');
    observed.set(row.date,row.approvedPtoMinutes);
  }
  const missingDates=[...days.keys()].filter(d=>!observed.has(d));
  const issues=[], intervals=[], ids=new Set();
  const first=days.get(startDate).start,last=days.get(endDate).end;
  for(const e of entries){
    if(!e||!isCanonicalId(e.id)||ids.has(e.id)||e.employeeId!==employeeId||typeof e.needsReview!=='boolean'||!Number.isSafeInteger(e.breakMinutes)||e.breakMinutes<0)throw new TypeError('Invalid or mixed attendance entry');
    ids.add(e.id);
    const a=utcMicros(e.clockIn),b=e.clockOut===null?null:utcMicros(e.clockOut);
    if(b!==null&&(b<=a||BigInt(e.breakMinutes)*minute>b-a))throw new TypeError('Invalid attendance interval or break');
    if(a>=last||(b!==null&&b<=first))continue;
    intervals.push({id:e.id,a,b});
    if(b===null||e.needsReview){issues.push({entryId:e.id,code:b===null?'OPEN_ENTRY':'NEEDS_REVIEW'});continue;}
    const pieces=[];
    for(const [date,day] of days){const lo=a>day.start?a:day.start,hi=b<day.end?b:day.end;if(hi>lo)pieces.push({date,elapsed:hi-lo});}
    // Aggregate only if break attribution is unambiguous. Never guess on a day boundary.
    if(e.breakMinutes>0&&(pieces.length!==1||pieces[0].elapsed!==b-a)){issues.push({entryId:e.id,code:'BREAK_ALLOCATION_REQUIRED'});continue;}
    for(const piece of pieces)days.get(piece.date).worked+=piece.elapsed-BigInt(e.breakMinutes)*minute;
  }
  intervals.sort((x,y)=>x.a<y.a?-1:x.a>y.a?1:0);
  let max=null,open=false;
  for(const i of intervals){if(open||(max!==null&&i.a<max))issues.push({entryId:i.id,code:'OVERLAP'});if(i.b===null)open=true;else if(max===null||i.b>max)max=i.b;}
  // Do not invent a payroll rounding policy for second/microsecond punches.
  for(const [date,day] of days)if(day.worked%minute!==0n)issues.push({date,code:'ROUNDING_REQUIRED'});
  if(missingDates.length||issues.length)return {status:'incomplete',employeeId,startDate,endDate,missingDates,issues};
  return {status:'preview',employeeId,startDate,endDate,days:[...days].map(([date,day])=>({employeeId,date,workedMinutes:Number(day.worked/minute),approvedPtoMinutes:observed.get(date),reconciled:true}))};
}

// Pure payroll preview. No database, authorization, snapshot finalization, or payroll submission.
// Input must be independently reconciled Timeclock daily net worked minutes, including authorized manual entries.
// No POS attendance source, cutover date, or external timeclock integration.
const addDays=(day,n)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const sunday=day=>addDays(day,-new Date(day+'T00:00:00Z').getUTCDay());
const endOfMonth=day=>{const d=new Date(day+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1,0);return d.toISOString().slice(0,10);};
const minutes=v=>Number.isSafeInteger(v)&&v>=0&&v<=1500;
function previewPayroll({employeeId,startDate,endDate,days}={}) {
  if(!isCanonicalId(employeeId)||!isCalendarDate(startDate)||!isCalendarDate(endDate))throw new TypeError('Invalid employee or dates');
  const startDay=startDate.slice(8), expectedEnd=startDay==='01'?startDate.slice(0,8)+'15':startDay==='16'?endOfMonth(startDate):null;
  if(expectedEnd!==endDate||!Array.isArray(days))throw new TypeError('Expected one semimonthly period');
  const coverageStart=sunday(startDate), coverageEnd=addDays(sunday(endDate),6), byDay=new Map();
  for(const row of days){
    if(!row||row.employeeId!==employeeId||!isCalendarDate(row.date)||row.date<coverageStart||row.date>coverageEnd||byDay.has(row.date))throw new TypeError('Invalid or duplicate daily record');
    // All attendance belongs to the same canonical Timeclock ledger.
    if(Object.hasOwn(row,'source')||!minutes(row.workedMinutes)||!minutes(row.approvedPtoMinutes)||row.reconciled!==true)throw new TypeError('Unreconciled or invalid daily record');
    byDay.set(row.date,row);
  }
  const missing=[];
  for(let d=coverageStart;d<=coverageEnd;d=addDays(d,1))if(!byDay.has(d))missing.push(d);
  if(missing.length)return {status:'incomplete',employeeId,startDate,endDate,coverageStart,coverageEnd,missingDates:missing};
  let workedMinutes=0,regularMinutes=0,overtimeMinutes=0,approvedPtoMinutes=0,weekWorked=0;
  const allocations=[];
  for(let d=coverageStart;d<=coverageEnd;d=addDays(d,1)){
    if(d===sunday(d))weekWorked=0;
    const row=byDay.get(d), regular=Math.min(row.workedMinutes,Math.max(0,2400-weekWorked)), overtime=row.workedMinutes-regular;
    weekWorked+=row.workedMinutes;
    if(d>=startDate&&d<=endDate){workedMinutes+=row.workedMinutes;regularMinutes+=regular;overtimeMinutes+=overtime;approvedPtoMinutes+=row.approvedPtoMinutes;allocations.push({date:d,workedMinutes:row.workedMinutes,regularMinutes:regular,overtimeMinutes:overtime,approvedPtoMinutes:row.approvedPtoMinutes});}
  }
  return {status:'preview',employeeId,startDate,endDate,coverageStart,coverageEnd,workedMinutes,regularMinutes,overtimeMinutes,approvedPtoMinutes,allocations};
}

