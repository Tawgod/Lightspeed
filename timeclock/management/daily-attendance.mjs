// Pure aggregation of a complete, reconciled, employee-scoped observation.
// No database access or authority; explicit coverage must be verified by the server.
import {isCanonicalId,isCalendarDate,utcMicros} from './attendance-validation.mjs';
import {centralInstant} from './manual-entry-preview.mjs';
const minute=60000000n;
const next=d=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+1);return x.toISOString().slice(0,10);};
function aggregate({employeeId,startDate,endDate,entries,coverage}={}) {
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
  if(missingDates.length||issues.length)return {status:'incomplete',employeeId,startDate,endDate,missingDates,issues};
  return {status:'preview',employeeId,startDate,endDate,days:[...days].map(([date,day])=>({employeeId,date,workedMicros:day.worked,approvedPtoMinutes:observed.get(date),reconciled:true}))};
}
// Owner policy: nearest minute only, with exact original timestamps retained.
// Round accumulated net worked time within each Central workweek, not each
// punch. Differences of rounded cumulative totals preserve weekly totals and
// avoid cumulative rounding drift or independent rounding at pay-period splits.
// For payroll callers coverage MUST begin on Sunday (as before).
export function aggregateDailyAttendanceExact(input){return aggregate(input)}
export function roundDailyAttendanceToMinutes(result){
 if(result.status!=='preview')return result;
 let cumulative=0n,previous=0n;
 const days=result.days.map(({workedMicros,...d})=>{
  if(new Date(d.date+'T00:00:00Z').getUTCDay()===0){cumulative=0n;previous=0n;}
  cumulative+=workedMicros;
  const rounded=(cumulative+minute/2n)/minute;
  const workedMinutes=Number(rounded-previous);previous=rounded;
  return {...d,workedMinutes};
 });
 return {...result,days};
}
export function aggregateDailyAttendance(input){return roundDailyAttendanceToMinutes(aggregate(input))}
