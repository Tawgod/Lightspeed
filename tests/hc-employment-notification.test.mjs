import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcContinuousSessionPg} from '../services/security/hcContinuousSessionPg.mjs';
import {createEmploymentOutbox} from '../.timeclock-source/timeclock/management/employment-change-outbox.mjs';
const tenant='fixture',employeeId='42',schema='hc_session_fixture_'+'a'.repeat(32),key='b'.repeat(64);
const ctx={tenant,environment:'test',site:'store',device:'desk',audience:'tools',generation:'g1'};
const policy={revision:'p1',tools:['orders'],operations:['catalog.product.read'],policy:{fields:['name']}};
const initial={employee:employeeId,version:'1',status:'ACTIVE',generation:'e1',policy,employment_version:'0',employment_hold:false,employment_fence:null,employment_expected:null};
const event={eventId:'11111111-1111-4111-8111-111111111111',tenant,employeeId,status:'INACTIVE',employmentGeneration:'22222222-2222-4222-8222-222222222222',changeVersion:'1',observedAt:'2026-12-02T00:00:00.123456Z'};
const clone=structuredClone;
function fake(){
 let state=clone(initial),receipt=null,revoked=false,generations=new Set(['e1']),touches=0,failCommit=false,previous;
 const calls=[];const answer=(rows=[],rowCount=rows.length)=>({rows:clone(rows),rowCount});
 async function query(sql,args=[]){calls.push(sql);
  if(sql==='BEGIN'){previous={state:clone(state),receipt:clone(receipt),revoked,generations:new Set(generations)};return answer();}
  if(sql==='COMMIT'){if(failCommit){failCommit=false;throw Error('lost acknowledgement');}return answer();}
  if(sql==='ROLLBACK'){({state,receipt,revoked,generations}=previous);return answer();}
  if(sql.includes('FOR UPDATE'))return answer([{version:'0',idle_ms:'900000'}]);
  if(sql.includes('LEFT JOIN'))return answer([{key,employee:employeeId,scope:ctx,generation:'e1',policy,created:'2000000',last_activity:'2000000',idle_until:'2900000',expires:'30800000',revision:'0',revoked,current_employee:state.employment_hold?null:employeeId,current_status:state.status,current_generation:state.generation,current_permission_revision:policy.revision,current_idle_ms:'900000'}]);
  if(sql.includes('SELECT employee,version'))return answer([state]);
  if(sql.includes('SELECT event FROM'))return answer(receipt?.eventId===args[1]?[{event:receipt}]:[]);
  if(sql.includes('SELECT 1 FROM'))return answer(generations.has(args[2])?[{exists:1}]:[]);
  if(sql.includes('SET employment_hold=true,employment_fence=$3')){state.employment_hold=true;state.employment_fence=args[2];state.employment_expected=args[3];return answer([],1);}
  if(sql.includes('SET employment_hold=true,employment_fence=NULL')){state.employment_hold=true;state.employment_fence=null;state.employment_expected=null;return answer([],1);}
  if(sql.includes('INSERT INTO')&&sql.includes('.revisions')){generations.add(args[2]);return answer([],1);}
  if(sql.includes('SET version=version+1,status=')){assert.equal(args[5],state.employment_fence);state={...state,version:String(Number(state.version)+1),status:args[2],generation:args[3],employment_version:args[4],employment_hold:false,employment_fence:null,employment_expected:null};return answer([],1);}
  if(sql.includes('SET revoked=true')){revoked=true;return answer([],1);}
  if(sql.includes('INSERT INTO')&&sql.includes('.employment_receipts')){receipt=JSON.parse(args[4]);return answer([],1);}
  if(sql.includes('SELECT * FROM'))return answer([{key,employee:employeeId,scope:ctx,generation:'e1',policy,created:'2000000',last_activity:'2000000',idle_until:'2900000',expires:'30800000',revision:'0',revoked}]);
  if(sql.includes('SET last_activity=')){touches++;return answer([],1);}
  throw Error('unexpected SQL '+sql);
 }
 const pool={query,connect:async()=>({query,release(){}})};
 let allow=true,committed=true;
 const make=()=>createHcContinuousSessionPg({pool,schema,tenant,environment:'test',isCurrent:()=>true,employmentNotifications:{authorizeFence:()=>allow,verifyCommittedEvent:()=>committed}});
 return {make,calls,state:()=>clone(state),revoked:()=>revoked,touches:()=>touches,allow:x=>allow=x,committed:x=>committed=x,loseAck:()=>failCommit=true};
}
const request={tenant,employeeId,changeVersion:'1'};
test('pre-change fence suspends joined currentness and blocks policy publication and activity',async()=>{const f=fake(),a=f.make();f.allow(false);assert.equal(await a.acquireEmploymentFence(request),null);assert.equal(f.calls.length,0);f.allow(true);const fence=await a.acquireEmploymentFence(request);assert.ok(fence);assert.equal(await a.verifyPreChangeFence({tenant,employeeId,fence}),true);assert.equal(await a.verifyPreChangeFence({tenant,employeeId,fence:{...fence,changeVersion:'2'}}),false);assert.equal(await a.acquireEmploymentFence(request),null);assert.equal(await a.continuousSession.readState({employeeId,scope:ctx}),null);assert.equal(await a.continuousSession.loadPermissions({employeeId,scope:ctx}),null);assert.equal((await a.store.readCurrent(key,ctx)).state,null);assert.equal(await a.store.touch(key,0,2000001,2900001,2000001),false);assert.equal(await a.publishState({employeeId,expectedVersion:1,status:'ACTIVE',employmentGeneration:'e1',permissionSnapshot:policy}),false);assert.equal(f.revoked(),false);assert.equal(f.touches(),0);});
test('actual Timeclock outbox delivery accepts only committed event and exact duplicate acknowledgement',async()=>{const f=fake(),a=f.make(),fence=await a.acquireEmploymentFence(request);assert.ok(fence);const row={event_id:event.eventId,tenant,employee_id:employeeId,status:event.status,generation:event.employmentGeneration,change_version:event.changeVersion,observed_at:event.observedAt};let acknowledgements=0;const outbox=createEmploymentOutbox({pool:{query:async sql=>{if(sql.startsWith('SELECT'))return {rows:[row],rowCount:1};acknowledgements++;return {rows:[{event_id:event.eventId}],rowCount:1};}},schema:'tc_employment_test_fixture',tenant,environment:'test',verifyPreChangeFence:a.verifyPreChangeFence,deliver:a.receiveEmploymentEvent});f.committed(false);assert.equal((await outbox.deliverNext()).status,'pending');assert.equal(f.state().employment_hold,true);f.committed(true);f.loseAck();assert.equal((await outbox.deliverNext()).status,'pending');assert.equal(acknowledgements,0);assert.equal(f.revoked(),true);assert.equal((await outbox.deliverNext()).status,'acknowledged');assert.equal(acknowledgements,1);assert.equal(f.state().status,'INACTIVE');assert.equal(f.state().employment_version,'1');assert.deepEqual(f.state().policy,policy);assert.equal(f.state().version,'2');assert.equal(await a.verifyPreChangeFence({tenant,employeeId,fence}),false);assert.equal((await a.continuousSession.readState({employeeId,scope:ctx})).status,'INACTIVE');assert.equal((await outbox.deliverNext()).status,'acknowledged');assert.equal(f.state().version,'2');assert.equal(await a.publishState({employeeId,expectedVersion:2,status:'ACTIVE',employmentGeneration:'e3',permissionSnapshot:policy}),false);});
test('unexpected committed version quarantines without falsely applying employment or altering permissions',async()=>{const f=fake(),a=f.make();await a.acquireEmploymentFence(request);assert.equal(await a.receiveEmploymentEvent({...event,changeVersion:'3'}),null);assert.equal(f.state().status,'ACTIVE');assert.equal(f.state().employment_hold,true);assert.equal(f.state().employment_fence,null);assert.deepEqual(f.state().policy,policy);assert.equal(await a.acquireEmploymentFence(request),null);assert.equal(await a.receiveEmploymentEvent(event),null);assert.equal((await a.store.readCurrent(key,ctx)).state,null);assert.equal(f.revoked(),false);});
test('malformed, foreign or unverified event has no database side effect',async()=>{const f=fake(),a=f.make();for(const e of [{...event,tenant:'other'},{...event,changeVersion:'01'},{...event,observedAt:'2026-02-31T00:00:00.000000Z'},{...event,pin:'0000'}])assert.equal(await a.receiveEmploymentEvent(e),null);f.committed(false);assert.equal(await a.receiveEmploymentEvent(event),null);assert.equal(f.calls.length,0);});
