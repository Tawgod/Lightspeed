// Actual owner PIN transport + actual Security session and selector. All persistence,
// permission assignment and trusted device context are test fixtures, not live authority.
import test from 'node:test';
import assert from 'node:assert/strict';
import {startDevelopmentPinFixture} from './development-pin-fixture.mjs';
import {createHcInstoreTimeclockClient} from '../../.security-source/services/security/hcInstoreTimeclockClient.mjs';
import {createHcInstoreSession} from '../../.security-source/services/security/hcInstoreSession.mjs';
import {selectHcToolPolicySnapshot} from '../../.security-source/services/security/hcToolPolicySnapshot.mjs';

test('shared continuous PIN session, actual Security selection and development-only scenarios',async t=>{
 let now=1000000,idleMs=900000,available=true,loads=0,touches=0;
 const f=await startDevelopmentPinFixture({enabled:true,environment:'test',createIdentityClient:createHcInstoreTimeclockClient,now:()=>now});
 // These independent fictional policy assignments deliberately differ per tool.
 // They are never operational grant IDs or a second evaluator.
 const read={operations:['catalog.product.read'],policy:{fields:['name']}},wide={operations:['catalog.product.read'],policy:{fields:['name','retail']}},stock={operations:['inventory.quantity.read'],policy:{fields:['quantity']}};
 const assignment=(revision,toolPolicies)=>({revision,tools:Object.keys(toolPolicies),operations:[...new Set(Object.values(toolPolicies).flatMap(v=>v.operations))],policy:{toolPolicies}});
 const policies=new Map([['91001',assignment('p1',{scanner:read,products:wide})],['91002',assignment('p2',{scanner:read,products:wide,inventory:stock})],['91003',assignment('p3',{scanner:read})],['91005',assignment('p5',{scanner:read})]]);
 const states=new Map(f.profiles.map(p=>[p.employeeId,{employeeId:p.employeeId,status:p.active?'ACTIVE':'INACTIVE',employmentGeneration:'e1',permissionRevision:policies.get(p.employeeId)?.revision??'p4'}]));
 const rows=new Map();
 const store={async insert(r){if(rows.has(r.key))return false;rows.set(r.key,structuredClone(r));return true;},async get(k){return structuredClone(rows.get(k)??null);},async touch(k,revision,t,until,last){const r=rows.get(k);if(!r||r.revoked||r.revision!==revision||t>=r.idleUntil||t>=r.expiresAt)return false;Object.assign(r,{revision:revision+1,idleUntil:until,lastActivityAt:last});touches++;return true;},async revoke(k){const r=rows.get(k);if(!r)return false;r.revoked=true;return true;},async readCurrent(k){const r=rows.get(k);return {record:structuredClone(r??null),state:available&&r?structuredClone(states.get(r.employeeId)??null):null,idleMs};}};
 const request=Object.freeze({fixture:true}),other=Object.freeze({fixture:true});
 const scope={tenant:'fixture',environment:'test',site:'store',device:'desk',audience:'hc-dev-fixture',generation:'g1'};
 const session=createHcInstoreSession({enabled:true,identity:f.identity,store,verifyContext:r=>r===request?scope:null,admitLogin:()=>true,now:()=>now,requestMaxMs:5000,continuousSession:{readState:({employeeId})=>available?structuredClone(states.get(employeeId)??null):null,loadPermissions:({employeeId})=>{loads++;return structuredClone(policies.get(employeeId)??null);},readIdleMs:()=>idleMs}});
 const login=id=>session.login(request,{employeeId:id,pin:f.fixturePin(id)??'0000'});
 try{
  let ordinary,manager,restricted;
  await t.test('real PIN login produces distinct shared permission snapshots; inactive and unenrolled denied',async()=>{
   ordinary=await login('91001');manager=await login('91002');restricted=await login('91003');for(const l of [ordinary,manager,restricted])assert.equal(l.status,'AUTHENTICATED');
   assert.equal(loads,3);assert.equal(f.metrics().pinReads,3);assert.equal((await login('91004')).status,'NOT_VERIFIED');assert.equal((await login('91005')).status,'NOT_VERIFIED');assert.equal(loads,3);
   assert.equal((await session.verify(other,ordinary.token)).status,'NOT_VERIFIED');
  });
  await t.test('100 alternating tool request leases reuse one login; no remote checks or policy reload',async()=>{
   const baseline=f.metrics(),beforeLoads=loads,beforeTouches=touches;
   for(let i=0;i<100;i++){const l=await session.beginRequest(request,ordinary.token);assert.equal(l.status,'AUTHENTICATED');const sel=selectHcToolPolicySnapshot(l.permissionSnapshot,i%2?'scanner':'products');assert.equal(sel.status,'SELECTED');assert.deepEqual(sel.snapshot.policy.fields,i%2?['name']:['name','retail']);assert.equal(await l.checkCurrent(),'CURRENT');assert.equal(await l.completeActivity(),true);}
   assert.deepEqual(f.metrics(),baseline);assert.equal(loads,beforeLoads);assert.equal(touches-beforeTouches,100);t.diagnostic(JSON.stringify({requests:100,additionalPinReads:0,additionalStatusReads:0,additionalPolicyLoads:0,activityTouches:100}));
  });
  await t.test('restricted selection denied, manager fixture has inventory; passive checks do not touch',async()=>{
   const before=touches,r=await session.beginRequest(request,restricted.token),m=await session.beginRequest(request,manager.token);assert.equal(selectHcToolPolicySnapshot(r.permissionSnapshot,'inventory').status,'DENIED');assert.equal(selectHcToolPolicySnapshot(m.permissionSnapshot,'inventory').status,'SELECTED');assert.equal((await session.verify(request,restricted.token)).status,'AUTHENTICATED');assert.equal(touches,before);
  });
  await t.test('central unavailable is fail closed, recovery and generation withdrawal',async()=>{
   const l=await session.beginRequest(request,ordinary.token);available=false;assert.equal(await l.checkCurrent(),'UNAVAILABLE');assert.equal((await session.verify(request,ordinary.token)).status,'UNAVAILABLE');available=true;assert.equal((await session.verify(request,ordinary.token)).status,'AUTHENTICATED');states.set('91001',{...states.get('91001'),status:'INACTIVE',employmentGeneration:'e2'});assert.equal(await l.checkCurrent(),'NOT_VERIFIED');assert.equal(await l.completeActivity(),false);assert.equal((await session.verify(request,ordinary.token)).status,'NOT_VERIFIED');
  });
  await t.test('adjusted idle deadline expires without passive extension; logout',async()=>{
   idleMs=60000;now+=60000;assert.equal((await session.verify(request,restricted.token)).status,'NOT_VERIFIED');idleMs=900000;assert.equal((await session.verify(request,restricted.token)).status,'NOT_VERIFIED');assert.equal((await session.logout(request,manager.token)).status,'LOGGED_OUT');assert.equal((await session.verify(request,manager.token)).status,'NOT_VERIFIED');
  });
 }finally{await f.close();}
});
