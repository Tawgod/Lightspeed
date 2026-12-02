import test from 'node:test';
import assert from 'node:assert/strict';
import {createHistoricalEntryStage} from './historical-entry-stage.mjs';
const input={employeeId:'42',clockIn:'2027-01-03T15:00:00Z',clockOut:'2027-01-03T23:00:00Z',breakMinutes:30,reason:'Cutover entry'};
const observedAt='2027-01-07T15:00:00Z',actorEmployeeId='43',admittedContext={fixture:true};
const ready={employee_exists:true,employee_active:true,overlaps:false,payroll_locked:false};
const saved={id:'123',employeeId:'42',clockIn:'2027-01-03T15:00:00.000000Z',clockOut:'2027-01-03T23:00:00.000000Z',breakMinutes:30,status:'CLOSED',needsReview:false,updatedAt:'2027-01-07T15:00:00.123456Z'};
const result=row=>({rowCount:1,rows:[row]});
function fixture({preflight=ready,readback=saved,auditId='124',auditReadback='124',denyPhase,failAudit=false}={}){
 const calls=[],phases=[];
 const client={async query(q,values){const text=typeof q==='string'?q:q.text;values=values??q.values;calls.push({text,values});
  if(text.startsWith('WITH target AS')){assert.deepEqual(values,['42',input.clockIn,input.clockOut]);return result(preflight);}
  if(text.startsWith('INSERT INTO time_entries')){assert.deepEqual(values,['42',input.clockIn,input.clockOut,30]);return result({id:'123'});}
  if(text.includes('FROM time_entries WHERE id=')){assert.deepEqual(values,['123','42']);return result(readback);}
  if(text.startsWith('INSERT INTO audit_log')){assert.equal(values[0],'employee:43');assert.equal(values[1],'123');assert.deepEqual(JSON.parse(values[2]),{...saved,reason:input.reason});if(failAudit)throw Error('fixture audit failure');return result({id:auditId});}
  if(text.startsWith('SELECT id::text AS id FROM audit_log')){assert.deepEqual(values,[auditId,'employee:43','123',JSON.stringify({...saved,reason:input.reason})]);return result({id:auditReadback});}
  throw Error('Unexpected query');
 }};
 const stage=createHistoricalEntryStage({enabled:true,environment:'test',verifyLockedAuthority:async q=>{assert.equal(q.client,client);assert.equal(q.admittedContext,admittedContext);assert.deepEqual(q.decision,{effect:'historical-entry-create',actorEmployeeId,proposal:input,observedAt});phases.push(q.phase);return q.phase!==denyPhase;}});
 return {calls,phases,run:(overrides={})=>stage.stage(client,{input,observedAt,actorEmployeeId,admittedContext,...overrides})};
}
test('disabled or non-test environment has no writer',()=>{assert.equal(createHistoricalEntryStage(),null);assert.equal(createHistoricalEntryStage({enabled:true,environment:'production',verifyLockedAuthority:()=>true}),null);});
test('stages exact historical row and audit on caller transaction, not commit',async()=>{const f=fixture();const r=await f.run();assert.deepEqual(r,{status:'staged',entry:saved,auditId:'124'});assert.ok(Object.isFrozen(r.entry));assert.deepEqual(f.phases,['before-preflight','before-effect','before-host-commit']);assert.equal(f.calls.length,5);assert.ok(f.calls.every(q=>!/^\s*(BEGIN|COMMIT|ROLLBACK)/.test(q.text)));});
test('missing authority or lock denies before SQL or before effect',async()=>{for(const phase of ['before-preflight','before-effect']){const f=fixture({denyPhase:phase});await assert.rejects(f.run(),/authority or common writer lock/);assert.equal(f.calls.length,phase==='before-preflight'?0:1);}});
test('inactive, overlapping or payroll-locked preflight never inserts',async()=>{for(const [field,value] of [['employee_active',false],['overlaps',true],['payroll_locked',true],['employee_active',null]]){const f=fixture({preflight:{...ready,[field]:value}});await assert.rejects(f.run(),/Historical entry blocked/);assert.equal(f.calls.length,1);}});
test('invalid interval or absent reason blocks before transaction effect',async()=>{for(const bad of [{clockOut:'2027-01-08T00:00:00Z'},{reason:''},{breakMinutes:-1}]){const f=fixture();await assert.rejects(f.run({input:{...input,...bad}}));assert.equal(f.calls.length,0);}});
test('wrong target or microsecond difference fails closed before audit',async()=>{for(const patch of [{employeeId:'44'},{clockIn:'2027-01-03T15:00:00.000001Z'},{breakMinutes:31}]){const f=fixture({readback:{...saved,...patch}});await assert.rejects(f.run(),/readback mismatch/);assert.equal(f.calls.length,3);}});
test('audit failure, audit mismatch and late fence failure throw for host rollback',async()=>{for(const config of [{failAudit:true},{auditReadback:'125'},{denyPhase:'before-host-commit'}]){const f=fixture(config);await assert.rejects(f.run());assert.ok(f.calls.length>=4);assert.ok(f.calls.every(q=>!/^\s*COMMIT/.test(q.text)));}});
