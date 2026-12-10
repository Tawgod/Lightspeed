import test from 'node:test';
import assert from 'node:assert/strict';
import {aggregateDailyAttendance as a} from './daily-attendance.mjs';
const base={employeeId:'42',startDate:'2027-01-04',endDate:'2027-01-05',coverage:['2027-01-04','2027-01-05'].map(date=>({employeeId:'42',date,reconciled:true,approvedPtoMinutes:0}))};
const row=(id,clockIn,clockOut,breakMinutes=0)=>({id,employeeId:'42',clockIn,clockOut,breakMinutes,needsReview:false});
const run=entries=>a({...base,entries});
test('manual and routine entries aggregate without source distinction; explicit unpaid minutes only',()=>{const r=run([row('1','2027-01-04T15:00:00Z','2027-01-04T19:00:00Z'),row('2','2027-01-04T19:00:00Z','2027-01-04T23:30:00Z',30)]);assert.equal(r.status,'preview');assert.deepEqual(r.days.map(x=>x.workedMinutes),[480,0]);});
test('overnight no-break interval apportioned at Central midnight',()=>{assert.deepEqual(run([row('1','2027-01-05T04:00:00Z','2027-01-05T08:00:00Z')]).days.map(x=>x.workedMinutes),[120,120]);});
test('overnight unpaid break needs allocation',()=>{assert.equal(run([row('1','2027-01-05T04:00:00Z','2027-01-05T08:00:00Z',30)]).issues[0].code,'BREAK_ALLOCATION_REQUIRED');});
test('missing coverage is not zero',()=>{const r=a({...base,entries:[],coverage:base.coverage.slice(0,1)});assert.deepEqual(r.missingDates,['2027-01-05']);assert.equal(r.days,undefined);});
test('open, review and overlapping records block preview',()=>{const r=run([row('1','2027-01-04T15:00:00Z',null),{...row('2','2027-01-04T16:00:00Z','2027-01-04T17:00:00Z'),needsReview:true}]);assert.deepEqual(r.issues.map(x=>x.code),['OPEN_ENTRY','NEEDS_REVIEW','OVERLAP']);});
test('nearest minute of accumulated net work, retaining exact punches',()=>{assert.equal(run([row('1','2027-01-04T15:00:01Z','2027-01-04T16:00:00Z')]).days[0].workedMinutes,60);});
test('mixed employees and duplicates rejected',()=>{const e=row('1','2027-01-04T15:00:00Z','2027-01-04T16:00:00Z');assert.throws(()=>run([e,e]));assert.throws(()=>run([{...e,employeeId:'43'}]));});
test('DST spring elapsed duration correct',()=>{const r=a({employeeId:'42',startDate:'2026-03-08',endDate:'2026-03-08',coverage:[{employeeId:'42',date:'2026-03-08',approvedPtoMinutes:0,reconciled:true}],entries:[row('1','2026-03-08T07:30:00Z','2026-03-08T08:30:00Z')]});assert.equal(r.days[0].workedMinutes,60);});
test('aggregated standalone ledger feeds existing semimonthly payroll preview',async()=>{
  const {previewPayroll}=await import('./payroll-preview.mjs');
  const coverage=Array.from({length:21},(_,i)=>({employeeId:'42',date:new Date(Date.UTC(2026,11,27+i)).toISOString().slice(0,10),reconciled:true,approvedPtoMinutes:0}));
  const entries=Array.from({length:6},(_,i)=>row(String(i+1),new Date(Date.UTC(2027,0,3+i,15)).toISOString(),new Date(Date.UTC(2027,0,3+i,23)).toISOString()));
  const result=a({employeeId:'42',startDate:'2026-12-27',endDate:'2027-01-16',coverage,entries});
  assert.equal(result.status,'preview');
  const p=previewPayroll({employeeId:'42',startDate:'2027-01-01',endDate:'2027-01-15',days:result.days});
  assert.equal(p.workedMinutes,2880);assert.equal(p.regularMinutes,2400);assert.equal(p.overtimeMinutes,480);
});

test('nearest minute ties, no per-punch or day rounding drift, Sunday reset',()=>{
 const r=run([row('1','2027-01-04T15:00:00Z','2027-01-04T15:00:20Z'),row('2','2027-01-04T16:00:00Z','2027-01-04T16:00:10Z'),row('3','2027-01-05T15:00:00Z','2027-01-05T15:00:20Z')]);assert.deepEqual(r.days.map(d=>d.workedMinutes),[1,0]);
 const days=['2027-01-09','2027-01-10'];const x=a({employeeId:'42',startDate:days[0],endDate:days[1],coverage:days.map(date=>({employeeId:'42',date,reconciled:true,approvedPtoMinutes:0})),entries:[row('1','2027-01-09T15:00:00Z','2027-01-09T15:00:29.999999Z'),row('2','2027-01-10T15:00:00Z','2027-01-10T15:00:30Z')]});assert.deepEqual(x.days.map(d=>d.workedMinutes),[0,1]);
});
