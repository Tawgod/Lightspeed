import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcOwnerLocalPinSession} from '../services/security/hcOwnerLocalPinSession.mjs';
const employeeId='42',generation='tc1-'+'a'.repeat(64),scope={tenant:'hobby-corner',environment:'test',audience:'hc-tools',site:'store',device:'fixture',generation:'v1'};
function rig(alphaCatalog){
 let t=1000,live=true,device=true,active=true,revision='p1',row=null,late=false,limited=false;
 const calls={pin:0,insert:0,revoke:0};
 const state=()=>({employeeId,status:active?'ACTIVE':'INACTIVE',employmentGeneration:generation,permissionRevision:revision});
 const employee={id:employeeId,canLookup:true,employmentGeneration:generation};
 const authority={isCurrent:async()=>live,verifyCaller:async()=>true,legacyIdentity:{authorize:async()=>employee},admitLogin:async()=>active,store:{
  insert:async r=>{calls.insert++;row=structuredClone(r);return true},
  get:async()=>structuredClone(row),readCurrent:async()=>({record:structuredClone(row),state:state(),idleMs:900000}),
  touch:async(k,revision,last,idle)=>{row={...row,revision:revision+1,lastActivityAt:last,idleUntil:idle};return true},expireIfDue:async()=>true,revoke:async()=>{calls.revoke++;row.revoked=true;return true}},
  continuousSession:{readState:async()=>state(),loadPermissions:async()=>({revision,tools:[],operations:[],policy:{toolPolicies:{}}}),readIdleMs:async()=>900000}};
 let checkCount=0;
 const runtime=createHcOwnerLocalPinSession({tenant:scope.tenant,audience:scope.audience,authority,now:()=>t,alphaCatalog,resolveLoginBucket:async s=>{checkCount++;return device&&s.device===scope.device?'device:fixture':null},authenticatePin:async pin=>{calls.pin++;return limited?{status:'RATE_LIMITED'}:pin==='0123'?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'}}});
 return {calls,runtime,row:()=>row,withdraw:()=>device=false,offline:()=>live=false,change:()=>revision='p2',limit:()=>limited=true,advance:()=>t=12000,invoke:(op,input,s=scope,deadline=10000)=>runtime.invoke(op,s,deadline,input)};
}
test('owner-local engine login, verify, logout, no alternate identity or grant',async()=>{
 const x=rig(),r=await x.invoke('login',{pin:'0123'});assert.equal(r.status,'AUTHENTICATED');assert.equal(r.employee.id,employeeId);assert.deepEqual(r.permissions.tools,[]);assert.equal(x.calls.pin,1);assert.equal(x.calls.insert,1);
 assert.equal((await x.invoke('verify',{token:r.token})).status,'AUTHENTICATED');
 assert.equal((await x.invoke('logout',{token:r.token})).status,'LOGGED_OUT');
 assert.equal((await x.invoke('verify',{token:r.token})).status,'NOT_VERIFIED');
});
test('independent scope, deadline, currentness and device checks deny before PIN',async()=>{
 const x=rig();assert.equal((await x.invoke('login',{pin:'0123'},{...scope,device:'foreign'})).status,'NOT_VERIFIED');
 assert.equal((await x.invoke('login',{pin:'0123'},scope,999)).status,'UNAVAILABLE');
 x.withdraw();assert.equal((await x.invoke('login',{pin:'0123'})).status,'NOT_VERIFIED');assert.equal(x.calls.pin,0);
 const y=rig();y.offline();assert.equal((await y.invoke('login',{pin:'0123'})).status,'NOT_VERIFIED');assert.equal(y.calls.pin,0);
});
test('rate limit, wrong PIN, policy withdrawal and other device session denial',async()=>{
 const x=rig();x.limit();assert.equal((await x.invoke('login',{pin:'0123'})).status,'RATE_LIMITED');assert.equal(x.calls.insert,0);
 const y=rig();assert.equal((await y.invoke('login',{pin:'0000'})).status,'NOT_VERIFIED');assert.equal(y.calls.insert,0);
 const z=rig(),r=await z.invoke('login',{pin:'0123'});assert.equal(r.status,'AUTHENTICATED');z.change();assert.equal((await z.invoke('verify',{token:r.token})).status,'NOT_VERIFIED');
});

test('complete composite browser operation keeps cookie and status contract',async()=>{
 const x=rig(),base='/HobbyCorner/private/session',req={scope,deadline:10000,method:'POST',path:base+'/login',body:'{"pin":"0123"}',cookie:''};
 const r=await x.runtime.browser(req);assert.equal(r.status,200);assert.equal(JSON.parse(r.body).session.employeeId,employeeId);assert.match(r.cookie,/^__Secure-hc-session=[A-Za-z0-9_-]{43}; Path=\/HobbyCorner\/; Secure; HttpOnly; SameSite=Strict$/);
 const cookie=r.cookie.split(';')[0];assert.equal((await x.runtime.browser({...req,method:'GET',path:base,body:'',cookie})).status,200);
 assert.equal((await x.runtime.browser({...req,cookie})).status,409);
 assert.equal((await x.runtime.browser({...req,path:base+'/logout',body:'',cookie})).status,200);
 assert.equal((await x.runtime.browser({...req,method:'GET',path:base,body:'',cookie})).status,401);
 assert.equal(x.calls.pin,1);
});

test('Alpha grant uses actual PIN session, denies revoked or unrelated operation and never changes stored roles',async()=>{
 let reads=0;const alphaCatalog={grant:{visibleTools:(id,p)=>id===employeeId&&p.tools.length===0?['products']:[],allow:q=>q.employeeId===employeeId&&q.permissions.tools.length===0&&q.tool==='products'&&q.operation==='detail'},client:{read:async()=>{reads++;return {name:'fixture'}}}};
 const x=rig(alphaCatalog),login=await x.invoke('login',{pin:'0123'});assert.equal(login.status,'AUTHENTICATED');assert.deepEqual(login.permissions.tools,[]);
 const args={scope,deadline:7000,token:login.token,tool:'products',operation:'detail',input:{productId:'P1',variantId:null}};
 assert.equal((await x.runtime.executeAlphaCatalog({...args,operation:'write'})).status,'DENIED');assert.equal(reads,0);
 assert.equal((await x.runtime.executeAlphaCatalog(args)).status,'AUTHORIZED');assert.equal(reads,1);assert.deepEqual(x.row().permissionSnapshot.tools,[]);
 await x.invoke('logout',{token:login.token});assert.notEqual((await x.runtime.executeAlphaCatalog(args)).status,'AUTHORIZED');assert.equal(reads,1);
});

test('live write execution derives employee from durable PIN session; denies revoked or unrelated effect',async()=>{
 let calls=0;const alphaCatalog={grant:{visibleTools:()=>['products'],allowWrite:q=>q.employeeId===employeeId&&q.permissions.tools.length===0&&q.tool==='products'&&['product.create','status'].includes(q.operation)},writer:{execute:async q=>{calls++;assert.equal(q.actor,employeeId);assert.equal(q.requestId,'10000000-0000-4000-8000-000000000002');return {state:'verified',retryAllowed:false,result:{requestId:q.requestId,providerId:'10000000-0000-4000-8000-000000000003',revision:'alpha2-'+'a'.repeat(64)}}}}};
 const x=rig(alphaCatalog),login=await x.invoke('login',{pin:'0123'});
 const args={scope,deadline:7000,token:login.token,tool:'products',operation:'product.create',requestId:'10000000-0000-4000-8000-000000000002',input:{name:'Fixture',sku:'0012',retail:'12.50'}};
 assert.equal((await x.runtime.executeAlphaWrite({...args,operation:'customer.create'})).status,'DENIED');assert.equal(calls,0);
 assert.equal((await x.runtime.executeAlphaWrite({...args,actor:'forged'})).status,'AUTHORIZED');assert.equal(calls,1);
 assert.equal((await x.runtime.executeAlphaWrite({...args,operation:'status',input:undefined})).status,'AUTHORIZED');assert.equal(calls,2);
 await x.invoke('logout',{token:login.token});assert.notEqual((await x.runtime.executeAlphaWrite(args)).status,'AUTHORIZED');assert.equal(calls,2);
});
