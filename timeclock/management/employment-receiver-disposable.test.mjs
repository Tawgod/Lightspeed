// Joint owner acceptance in Core's disposable PostgreSQL16 job only.
// Exact Security checkout at .session-security-source alongside Timeclock checkout.
// No deployed DB, credentials, transport or real employee records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createEmploymentOutbox,employmentOutboxSchemaSql,createCommittedEmploymentProof} from './employment-change-outbox.mjs';
const tenant='fixture';
const policy={revision:'p1',tools:['products'],operations:['catalog.product.read'],policy:{toolPolicies:{products:{operations:['catalog.product.read'],policy:{fields:['name']}}}}};
const columns='id::text AS id,active,pin_hash,lightspeed_user_id,discord_user_id';
const key=token=>createHash('sha256').update(token).digest('hex');
const context=device=>({tenant,environment:'test',site:'fixture-store',device,audience:'fixture-tools',generation:'g1'});
function disposable(value){const u=new URL(value);if(!['postgres:','postgresql:'].includes(u.protocol)||!['127.0.0.1','localhost'].includes(u.hostname)||u.pathname!=='/hc_test'||u.username!=='hc_test'||u.search||u.hash)throw Error('Explicit loopback disposable hc_test required');return u.href;}

test('joint real PG Timeclock outbox and Security employment receiver',async t=>{
 const connectionString=disposable(process.env.HC_TEST_DATABASE_URL);
 const {default:pg}=await import('pg');
 const {createHcContinuousSessionPg,initializeHcContinuousSessionPgFixture}=await import('../../../.session-security-source/services/security/hcContinuousSessionPg.mjs');
 const {createHcInstoreSession}=await import('../../../.session-security-source/services/security/hcInstoreSession.mjs');
 const tc='tc_employment_test_'+randomUUID().replaceAll('-',''),sec='hc_session_fixture_'+randomUUID().replaceAll('-','');
 const options={connectionString,max:4,connectionTimeoutMillis:3000,statement_timeout:5000,lock_timeout:4000};
 const p=new pg.Pool(options),q=new pg.Pool(options),proof=new pg.Pool(options);
 let authorized=true,lost=false,pins=0,activeChecks=0;
 // Independent committed source proof: a distinct pool reads the exact retained immutable row.
 // This is a fixture callback, not actual authenticated service transport.
 let proofAllowed=true,denyConfirm=false,proofReads=0;
 const verifyCommittedEvent=createCommittedEmploymentProof({enabled:true,pool:{query:async(...args)=>{proofReads++;return proof.query(...args);}},schema:tc,tenant,environment:'test',verifyReadAuthority:({phase})=>proofAllowed&&!(denyConfirm&&phase==='before-confirm')});

 const receiver=pool=>createHcContinuousSessionPg({pool,schema:sec,tenant,environment:'test',isCurrent:()=>true,employmentNotifications:{authorizeFence:()=>authorized,verifyCommittedEvent}});
 const makeSession=(r,device)=>createHcInstoreSession({enabled:true,store:r.store,continuousSession:r.continuousSession,verifyContext:()=>context(device),admitLogin:()=>true,requestMaxMs:5000,identity:{verifyPin:async id=>{pins++;const v=(await proof.query(`SELECT active FROM ${tc}.employees WHERE id=$1`,[id])).rows[0];return v?.active?{status:'VERIFIED',employee:{id,active:true,employeeNumber:null}}:{status:'NOT_VERIFIED'};},checkActive:async()=>{activeChecks++;throw Error('unexpected remote check');}}});
 try{
  await p.query(employmentOutboxSchemaSql(tc));
  await p.query(`CREATE TABLE ${tc}.employees(id bigint PRIMARY KEY,active boolean NOT NULL,pin_hash text,lightspeed_user_id text,discord_user_id text); INSERT INTO ${tc}.employees VALUES(42,true,'fictional-marker','ext42',NULL),(43,true,'fictional-marker2','ext43',NULL)`);
  await initializeHcContinuousSessionPgFixture({pool:q,schema:sec,tenant,environment:'test'});
  const a=receiver(q),b=receiver(proof);
  const outbox=createEmploymentOutbox({pool:p,schema:tc,tenant,environment:'test',verifyPreChangeFence:a.verifyPreChangeFence,deliver:async event=>{const ack=await b.receiveEmploymentEvent(event);if(lost)throw Error('fixture lost committed acknowledgement');return ack;}});
  for(const employeeId of ['42','43'])assert.equal(await a.publishState({employeeId,expectedVersion:0,status:'ACTIVE',employmentGeneration:'initial-'+employeeId,permissionSnapshot:policy}),true);
  const s1=makeSession(a,'desk1'),s2=makeSession(b,'desk2');
  const login=(s,id)=>s.login({}, {employeeId:id,pin:'1234'});
  async function change(id,version,active,{rollback=false,onStaged}={}){
   const c=await p.connect();let ended=false;
   try{
    await c.query('BEGIN');
    const before=(await c.query(`SELECT ${columns} FROM ${tc}.employees WHERE id=$1 FOR UPDATE`,[id])).rows[0];
    assert.ok(before);assert.notEqual(before.active,active);
    // The canonical row lock prevents two local writers from acquiring the same fence.
    const fence=await a.acquireEmploymentFence({tenant,employeeId:id,changeVersion:version});assert.ok(fence);
    assert.equal(await b.acquireEmploymentFence({tenant,employeeId:id,changeVersion:version}),null);
    const after=(await c.query(`UPDATE ${tc}.employees SET active=$2 WHERE id=$1 RETURNING ${columns}`,[id,active])).rows[0];
    const event=await outbox.stage(c,{before,after,fence});assert.equal(event.changeVersion,version);
    if(onStaged)await onStaged(event);
    await c.query(rollback?'ROLLBACK':'COMMIT');ended=true;return event;
   }finally{if(!ended)await c.query('ROLLBACK').catch(()=>{});c.release();}
  }
  await t.test('real two-device hold, uncommitted event denial, commit and lost acknowledgement recovery',async()=>{
   const l1=await login(s1,'42'),l2=await login(s2,'42');assert.equal(l1.status,'AUTHENTICATED');assert.equal(l2.status,'AUTHENTICATED');
   const lease=await s1.beginRequest({},l1.token);assert.equal(lease.status,'AUTHENTICATED');
   const event=await change('42','1',false,{onStaged:async e=>{
    assert.equal(await lease.checkCurrent(),'UNAVAILABLE');assert.equal(await lease.completeActivity(),false);
    assert.equal((await s2.verify({},l2.token)).status,'UNAVAILABLE');assert.equal((await login(s2,'42')).status,'UNAVAILABLE');
    assert.equal(await verifyCommittedEvent(e),false);assert.equal(await b.receiveEmploymentEvent(e),null);assert.deepEqual(await outbox.deliverNext(),{status:'empty'});
   }});
   assert.equal(await verifyCommittedEvent(event),true);
   // Wrong status, version, employee or generation is never committed proof.
   for(const altered of [{status:'ACTIVE'},{changeVersion:'2'},{employeeId:'43'},{employmentGeneration:randomUUID()},{observedAt:'2027-01-01T00:00:00.000000Z'}])assert.equal(await verifyCommittedEvent({...event,...altered}),false);
   const beforeReads=proofReads;proofAllowed=false;assert.equal(await verifyCommittedEvent(event),false);assert.equal(proofReads,beforeReads);proofAllowed=true;
   denyConfirm=true;assert.equal(await verifyCommittedEvent(event),false);denyConfirm=false;assert.equal(await verifyCommittedEvent(event),true);
   assert.equal(createCommittedEmploymentProof({enabled:true,environment:'production'}),null);
   lost=true;
   assert.deepEqual(await outbox.deliverNext(),{status:'pending',eventId:event.eventId});
   assert.equal((await a.store.get(key(l1.token))).revoked,true);assert.equal((await b.store.get(key(l2.token))).revoked,true);
   assert.equal((await s2.verify({},l2.token)).status,'NOT_VERIFIED');assert.equal(await lease.checkCurrent(),'NOT_VERIFIED');
   const state=await q.query(`SELECT status,policy,employment_version::text,employment_hold FROM ${sec}.state WHERE tenant=$1 AND employee='42'`,[tenant]);
   assert.deepEqual(state.rows[0],{status:'INACTIVE',policy,employment_version:'1',employment_hold:false});
   lost=false;assert.deepEqual(await outbox.deliverNext(),{status:'acknowledged',eventId:event.eventId});assert.deepEqual(await outbox.deliverNext(),{status:'empty'});
   assert.equal((await q.query(`SELECT count(*)::int AS n FROM ${sec}.employment_receipts WHERE tenant=$1`,[tenant])).rows[0].n,1);
   const next=await change('42','2',true);assert.notEqual(next.employmentGeneration,event.employmentGeneration);assert.equal((await outbox.deliverNext()).status,'acknowledged');
   assert.equal((await s1.verify({},l1.token)).status,'NOT_VERIFIED');const fresh=await login(s1,'42');assert.equal(fresh.status,'AUTHENTICATED');assert.equal((await s1.verify({},fresh.token)).status,'AUTHENTICATED');assert.equal(activeChecks,0);
  });
  await t.test('rollback leaves no event or employee change and holds access until reviewed recovery',async()=>{
   const l=await login(s2,'43');assert.equal(l.status,'AUTHENTICATED');
   const e=await change('43','1',false,{rollback:true});assert.equal(await verifyCommittedEvent(e),false);assert.equal(await b.receiveEmploymentEvent(e),null);
   assert.equal((await proof.query(`SELECT active FROM ${tc}.employees WHERE id=43`)).rows[0].active,true);assert.deepEqual(await outbox.deliverNext(),{status:'empty'});
   assert.equal((await s2.verify({},l.token)).status,'UNAVAILABLE');assert.equal((await a.store.get(key(l.token))).revoked,false);
   assert.equal(await a.acquireEmploymentFence({tenant,employeeId:'43',changeVersion:'1'}),null);assert.equal(await a.publishState({employeeId:'43',expectedVersion:1,status:'ACTIVE',employmentGeneration:'new',permissionSnapshot:policy}),false);
  });
  await t.test('withdrawn fixture authority never acquires a new fence',async()=>{authorized=false;assert.equal(await a.acquireEmploymentFence({tenant,employeeId:'42',changeVersion:'3'}),null);assert.equal(activeChecks,0);assert.ok(pins>=3);});
 }finally{try{await p.query(`DROP SCHEMA IF EXISTS ${tc} CASCADE`);await q.query(`DROP SCHEMA IF EXISTS ${sec} CASCADE`);}finally{await Promise.allSettled([p.end(),q.end(),proof.end()]);}}
});
