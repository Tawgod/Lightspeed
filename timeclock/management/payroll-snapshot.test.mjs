import test from 'node:test';
import assert from 'node:assert/strict';
import {preparePayrollSnapshot as prepare,exportPayrollPreviewCsv as csv} from './payroll-snapshot.mjs';
const days=id=>Array.from({length:21},(_,i)=>({employeeId:id,date:new Date(Date.UTC(2026,11,27+i)).toISOString().slice(0,10),workedMinutes:0,approvedPtoMinutes:0,reconciled:true}));
function fixture(){
  const a=days('42'),b=days('9223372036854775807');
  for(const d of a)if(d.date>='2027-01-03'&&d.date<='2027-01-08')d.workedMinutes=480;
  b.find(d=>d.date==='2027-01-04').approvedPtoMinutes=120;
  return {startDate:'2027-01-01',endDate:'2027-01-15',sourceRevision:'fixture:1',employeeIds:['42','9223372036854775807'],observations:[{employeeId:'42',days:a},{employeeId:'9223372036854775807',days:b}]};
}
test('multi-employee exact totals and overtime from existing calculator',()=>{const r=prepare(fixture());assert.equal(r.status,'preview');assert.deepEqual(r.manifest.totals,{workedMinutes:2880,regularMinutes:2400,overtimeMinutes:480,approvedPtoMinutes:120});assert.equal(r.manifest.employees[1].employeeId,'9223372036854775807');});
test('canonical content and digest independent of input ordering',()=>{const f=fixture(),a=prepare(f);f.employeeIds.reverse();f.observations.reverse();for(const e of f.observations)e.days.reverse();assert.deepEqual(prepare(f),a);});
test('full week coverage and revision affect digest even outside report period',()=>{const f=fixture(),a=prepare(f);f.observations[0].days[0].workedMinutes=1;assert.notEqual(prepare(f).digest,a.digest);f.observations[0].days[0].workedMinutes=0;f.sourceRevision='fixture:2';assert.notEqual(prepare(f).digest,a.digest);});
test('candidate recursively frozen and detached from inputs',()=>{const f=fixture(),r=prepare(f);f.observations[0].days[0].workedMinutes=10;assert.equal(r.manifest.employees[0].coverage[0].workedMinutes,0);assert.throws(()=>{r.manifest.employees[0].allocations[0].workedMinutes=2;});assert.throws(()=>{r.manifest.totals.workedMinutes=0;});});
test('missing employee or dates blocks whole report without totals',()=>{const f=fixture();f.observations.pop();f.observations[0].days.shift();const r=prepare(f);assert.equal(r.status,'incomplete');assert.equal(r.manifest,undefined);assert.deepEqual(r.issues.map(i=>i.code),['MISSING_DATES','MISSING_EMPLOYEE']);assert.equal(csv(f).csv,undefined);});
test('duplicate or extra employee and malformed inputs rejected',()=>{for(const edit of [f=>f.employeeIds.push('42'),f=>f.observations.push(f.observations[0]),f=>f.observations.push({employeeId:'1',days:[]}),f=>f.employeeIds=[],f=>f.sourceRevision='=formula',f=>f.endDate='2027-01-14',f=>f.observations[0].days[0].reconciled=false]){const f=fixture();edit(f);assert.throws(()=>prepare(f));}});
test('neutral exact-minute CSV no totals or identifiers lost',()=>{const f=fixture(),r=csv(f);assert.equal(r.digest,prepare(f).digest);assert.equal(r.csv,'employee_id,period_start,period_end,worked_minutes,regular_minutes,overtime_minutes,approved_pto_minutes\r\n42,2027-01-01,2027-01-15,2880,2400,480,0\r\n9223372036854775807,2027-01-01,2027-01-15,0,0,0,120\r\n');});
