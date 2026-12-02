// Real PostgreSQL acceptance only. Run in Core's existing disposable PG16 job.
// Never use a deployed database, vendor connection, or real employee records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {createHcInstoreSession} from '../services/security/hcInstoreSession.mjs';
import {createHcContinuousSessionPg,initializeHcContinuousSessionPgFixture} from '../services/security/hcContinuousSessionPg.mjs';
const tenant='fixture',ctx={tenant,environment:'test',site:'store',device:'desk',audience:'tools',generation:'g1'};
const policy=revision=>({revision,tools:['scanner','products'],operations:['catalog.product.read'],policy:{toolPolicies:{scanner:{operations:['catalog.product.read'],policy:{fields:['name']}},products:{operations:['catalog.product.read'],policy:{fields:['name','retail']}}}}});
const initial={employeeId:'42',expectedVersion:0,status:'ACTIVE',employmentGeneration:'e1',permissionSnapshot:policy('p1')};
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
test('actual isolated PostgreSQL sessions: coherent reads, concurrent activity, central invalidation and durable expiry',async t=>{
 const u=new URL(process.env.HC_TEST_DATABASE_URL);
 if(!['postgres:','postgresql:'].includes(u.protocol)||!['127.0.0.1','localhost'].includes(u.hostname)||u.pathname!=='/hc_test'||u.username!=='hc_test'||u.search||u.hash)throw Error('Explicit local disposable hc_test required');
 const schema='hc_session_fixture_'+randomUUID().replaceAll('-','');
 let p1=new pg.Pool({connectionString:u.href,max:4}),p2=new pg.Pool({connectionString:u.href,max:4});
 let available=true,now=2000000,pins=0,loads=0,active=0,reads=0,touches=0;
 const make=pool=>createHcContinuousSessionPg({pool,schema,tenant,environment:'test',isCurrent:()=>available});
 const service=a=>createHcInstoreSession({enabled:true,store:{...a.store,readCurrent:async(...q)=>{reads++;return a.store.readCurrent(...q);},touch:async(...q)=>{touches++;return a.store.touch(...q);}},identity:{verifyPin:async()=>{pins++;return {status:'VERIFIED',employee:{id:'42',active:true,employeeNumber:null}};},checkActive:async()=>{active++;throw Error('unexpected remote check');}},verifyContext:()=>ctx,admitLogin:()=>true,now:()=>now,requestMaxMs:5000,continuousSession:{...a.continuousSession,loadPermissions:async q=>{loads++;return a.continuousSession.loadPermissions(q);}}});
 try{
  await initializeHcContinuousSessionPgFixture({pool:p1,schema,tenant,environment:'test'});
  let a=make(p1),b=make(p2),s1=service(a),s2=service(b);assert.equal(await a.publishState(initial),true);
  const login=()=>s1.login({}, {employeeId:'42',pin:'1234'}),l=await login();assert.equal(l.status,'AUTHENTICATED');assert.equal(l.idleUntil,now+900000);const k=tokenHash(l.token);assert.ok(await a.store.get(k));assert.equal(await a.store.get(l.token),null);
  const readBefore=reads,start=performance.now();for(let i=0;i<300;i++){const lease=await (i%2?s1:s2).beginRequest({},l.token);assert.equal(lease.status,'AUTHENTICATED');for(let f=0;f<5;f++)assert.equal(await lease.checkCurrent(),'CURRENT');assert.equal(await lease.completeActivity(),true);}
  assert.equal(pins,1);assert.equal(loads,1);assert.equal(active,0);assert.equal(reads-readBefore,2400);assert.equal(touches,300);t.diagnostic(JSON.stringify({leases:300,pins,loads,active,joinedReadCallbacks:reads-readBefore,activityTouches:touches,elapsedMs:+(performance.now()-start).toFixed(3)}));
  now+=1000;const record=await a.store.get(k);assert.equal((await s2.verify({},l.token)).status,'AUTHENTICATED');assert.deepEqual(await b.store.get(k),record);
  const leases=await Promise.all([s1.beginRequest({},l.token),s2.beginRequest({},l.token)]);assert.deepEqual(await Promise.all(leases.map(v=>v.completeActivity())),[true,true]);const updated=await a.store.get(k);assert.equal(updated.revision,record.revision+2);
  assert.equal(await b.store.expireIfDue(k,record.revision,record.idleUntil),false);assert.equal((await a.store.get(k)).revoked,false);
  await p1.end();p1=new pg.Pool({connectionString:u.href,max:4});a=make(p1);s1=service(a);assert.equal((await s1.verify({},l.token)).status,'AUTHENTICATED');assert.equal(loads,1);
  available=false;assert.equal((await s1.verify({},l.token)).status,'UNAVAILABLE');available=true;assert.equal((await s2.verify({},l.token)).status,'AUTHENTICATED');
  const l2=await login(),outstanding=await s2.beginRequest({},l.token);assert.equal(l2.status,'AUTHENTICATED');assert.equal(await b.publishState({...initial,expectedVersion:1,permissionSnapshot:policy('p2')}),true);assert.equal(await outstanding.checkCurrent(),'NOT_VERIFIED');assert.equal(await outstanding.completeActivity(),false);assert.equal((await s1.verify({},l2.token)).status,'NOT_VERIFIED');assert.equal((await a.store.get(k)).revoked,true);
  assert.equal(await a.publishState({...initial,expectedVersion:1,permissionSnapshot:policy('p3')}),false);assert.equal(await a.publishState({...initial,expectedVersion:2}),false);
  const l3=await login();assert.equal(l3.status,'AUTHENTICATED');now+=60000;assert.equal(await b.setIdleMs({expectedVersion:0,idleMs:30000,now}),true);assert.equal(await a.setIdleMs({expectedVersion:1,idleMs:900000,now}),true);assert.equal((await s2.verify({},l3.token)).status,'NOT_VERIFIED');
  const l4=await login();assert.equal(l4.status,'AUTHENTICATED');assert.equal(await b.publishState({...initial,expectedVersion:2,status:'INACTIVE',employmentGeneration:'e2',permissionSnapshot:policy('p2')}),true);assert.equal((await s1.verify({},l4.token)).status,'NOT_VERIFIED');assert.equal((await login()).status,'NOT_VERIFIED');assert.equal(await a.publishState({...initial,expectedVersion:3,permissionSnapshot:policy('p2')}),false);
  assert.equal(await a.publishState({...initial,expectedVersion:3,employmentGeneration:'e3',permissionSnapshot:policy('p2')}),true);assert.equal((await s2.verify({},l4.token)).status,'NOT_VERIFIED');const l5=await login();assert.equal(l5.status,'AUTHENTICATED');assert.equal((await s2.logout({},l5.token)).status,'LOGGED_OUT');assert.equal((await s1.verify({},l5.token)).status,'NOT_VERIFIED');assert.equal(active,0);
 }finally{try{await p2.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');}finally{await Promise.allSettled([p1.end(),p2.end()]);}}
});
