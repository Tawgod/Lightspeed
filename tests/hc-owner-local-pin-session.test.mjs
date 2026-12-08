import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcOwnerLocalPinSession} from '../services/security/hcOwnerLocalPinSession.mjs';
const employeeId='42',generation='tc1-'+'a'.repeat(64),scope={tenant:'hobby-corner',environment:'test',audience:'hc-tools',site:'store',device:'fixture',generation:'v1'};
function rig({assignedTools=[],assignedOperations=[],toolPolicies={}}={}){
 let t=1000,live=true,device=true,active=true,revision='p1',row=null,late=false,limited=false;
 const calls={pin:0,insert:0,revoke:0};
 const state=()=>({employeeId,status:active?'ACTIVE':'INACTIVE',employmentGeneration:generation,permissionRevision:revision});
 const employee={id:employeeId,canLookup:true,employmentGeneration:generation};
 const authority={isCurrent:async()=>live,verifyCaller:async()=>true,legacyIdentity:{authorize:async()=>employee},admitLogin:async()=>active,store:{
  insert:async r=>{calls.insert++;row=structuredClone(r);return true},
  get:async()=>structuredClone(row),readCurrent:async()=>({record:structuredClone(row),state:state(),idleMs:900000}),
  touch:async(k,revision,t,newIdle,lastActivityAt)=>{if(!row||row.key!==k||row.revision!==revision||row.revoked)return false;row={...row,revision:revision+1,idleUntil:newIdle,lastActivityAt};return true},expireIfDue:async()=>true,revoke:async()=>{calls.revoke++;row.revoked=true;return true}},
  continuousSession:{readState:async()=>state(),loadPermissions:async()=>({revision,tools:assignedTools,operations:assignedOperations,policy:{toolPolicies}}),readIdleMs:async()=>900000}};
 let checkCount=0;
 const runtime=createHcOwnerLocalPinSession({tenant:scope.tenant,audience:scope.audience,authority,now:()=>t,resolveLoginBucket:async s=>{checkCount++;return device&&s.device===scope.device?'device:fixture':null},authenticatePin:async pin=>{calls.pin++;return limited?{status:'RATE_LIMITED'}:pin==='0123'?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'}}});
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

test('real owner session engine shared tool read, tool isolation, policy and resource fences',async()=>{
 const op='catalog.product.read',x=rig({assignedTools:['products','scanner'],assignedOperations:[op],toolPolicies:{products:{operations:[op],policy:{resource:'P'}},scanner:{operations:[],policy:{}}}});
 let reads=0,decisions=0,projected=0;
 const route={id:'product-exact-read',tool:'products',operation:op,decode:i=>i?.id==='P'&&Object.keys(i).length===1?i:null,authorize:async(ctx,p)=>{decisions++;return {context:ctx,allowed:p.policy.resource===ctx.target.id,scope:{fields:['productId','name']}}},read:async()=>{reads++;return {productId:'P',name:'Synthetic',secret:'not projected'}},project:async(ctx,g,raw)=>{projected++;return {productId:raw.productId,name:raw.name}}};
 const consumer=x.runtime.createReadConsumer([route,{...route,id:'scanner-exact-read',tool:'scanner'}]);
 const r=await x.invoke('login',{pin:'0123'});assert.equal(r.status,'AUTHENTICATED');
 const req={scope,deadline:8000,token:r.token,routeId:route.id,input:{id:'P'}};
 assert.deepEqual(await consumer.execute(req),{status:'AUTHORIZED',data:{productId:'P',name:'Synthetic'}});assert.equal(reads,1);assert.equal(decisions,2);assert.equal(projected,1);
 assert.equal((await consumer.execute({...req,routeId:'scanner-exact-read'})).status,'DENIED');assert.equal(reads,1);
 assert.equal((await consumer.execute({...req,routeId:'unregistered'})).status,'DENIED');
 assert.equal((await consumer.execute({...req,input:{id:'OTHER'}})).status,'INVALID_INPUT');
 x.change();assert.equal((await consumer.execute(req)).status,'SESSION_REQUIRED');assert.equal(reads,1);
});
test('withdrawal during provider read denies disclosure; no extra PIN checks',async()=>{
 const op='catalog.product.read',x=rig({assignedTools:['products'],assignedOperations:[op],toolPolicies:{products:{operations:[op],policy:{}}}});
 const r=await x.invoke('login',{pin:'0123'});assert.equal(r.status,'AUTHENTICATED');let reads=0;
 const consumer=x.runtime.createReadConsumer([{id:'r',tool:'products',operation:op,decode:i=>i,authorize:async ctx=>({context:ctx,allowed:true,scope:{}}),read:async()=>{reads++;x.withdraw();return {name:'never disclose'}},project:async(_c,_s,v)=>v}]);
 const result=await consumer.execute({scope,deadline:8000,token:r.token,routeId:'r',input:{id:'P'}});assert.equal(result.status,'SESSION_REQUIRED');assert.equal(Object.hasOwn(result,'data'),false);assert.equal(reads,1);assert.equal(x.calls.pin,1);
});

test('existing domain authorities receive one bound opaque local session, never bearer; close prevents reuse',async()=>{
 const op='catalog.product.read',x=rig({assignedTools:['products'],assignedOperations:[op],toolPolicies:{products:{operations:[op],policy:{}}}});
 const login=await x.invoke('login',{pin:'0123'});let saved,lease;
 const run=async a=>{saved=a;assert.equal(typeof a.token,'object');assert.notEqual(a.token,login.token);assert.equal(a.resolveTool(a.request),'products');assert.equal((await a.session.beginRequest({},a.token)).status,'UNAVAILABLE');assert.equal((await a.session.beginRequest(a.request,login.token)).status,'UNAVAILABLE');lease=await a.session.beginRequest(a.request,a.token);assert.equal(lease.status,'AUTHENTICATED');assert.equal(await a.session.beginRequest(a.request,a.token),lease);assert.equal(await lease.checkCurrent(),'CURRENT');return {status:'DOMAIN_OK'}};
 const c=x.runtime.createDomainConsumer([{id:'read',tool:'products',run},{id:'other',tool:'scanner',run:async()=>{throw Error('unassigned domain must not run')}}]);
 const request={scope,deadline:8000,token:login.token,routeId:'read',input:{id:'P'}};
 assert.equal((await c.execute(request)).status,'DOMAIN_OK');assert.equal(saved.resolveTool(saved.request),null);assert.equal(await lease.checkCurrent(),'UNAVAILABLE');assert.equal((await saved.session.beginRequest(saved.request,saved.token)).status,'UNAVAILABLE');assert.equal((await c.execute({...request,routeId:'other'})).status,'NOT_VERIFIED');assert.equal(x.calls.pin,1);
});

test('passive administration reuses exact existing PIN session without touch or revocation inside control lock',async()=>{
 const x=rig(),r=await x.invoke('login',{pin:'0123'}),req={scope,deadline:8000,token:r.token};
 const original=structuredClone(x.row()),v=await x.runtime.verifyAdminSession(req);assert.equal(v.status,'AUTHENTICATED');assert.equal(v.employeeId,'42');assert.match(v.binding,/^[a-f0-9]{64}$/);assert.notEqual(v.binding,r.token);assert.deepEqual(x.row(),original);assert.equal(x.calls.pin,1);
 assert.equal((await x.runtime.verifyAdminSession({...req,token:'a'.repeat(43)})).status,'NOT_VERIFIED');
 x.change();assert.equal((await x.runtime.verifyAdminSession(req)).status,'NOT_VERIFIED');assert.equal(x.calls.revoke,0);assert.deepEqual(x.row(),original)
});
test('admin proof must be bound to current existing session, current exact grant and strong factor for mutations',async()=>{
 const {createHcSettingsAdminAuthority}=await import('../services/security/hcSettingsAdminAuthority.mjs');
 const x=rig(),r=await x.invoke('login',{pin:'0123'}),req={scope,deadline:8000,token:r.token};let method='passkey',other=false,grant=true,freshness=300000;
 const a=createHcSettingsAdminAuthority({now:()=>1000,verifyEmployeeSession:()=>x.runtime.verifyAdminSession(req),verifyBoundFactor:async(_c,b)=>({verified:true,employeeId:b.employeeId,binding:other?'f'.repeat(64):b.binding,method,authenticatedAtMs:999,expiresAtMs:10000}),canAdmin:async()=>grant,readFreshness:async()=>freshness});
 assert.equal((await a({}, {operation:'workstations.manage'})).employeeId,'42');method='totp';assert.equal(await a({}, {operation:'permissions.manage'}),null);assert.equal((await a({}, {operation:'permissions.read'})).method,'totp');other=true;assert.equal(await a({}, {operation:'permissions.read'}),null);other=false;grant=false;assert.equal(await a({}, {operation:'permissions.read'}),null);grant=true;freshness=0;assert.equal(await a({}, {operation:'permissions.read'}),null);freshness=300000;x.withdraw();assert.equal(await a({}, {operation:'permissions.read'}),null);
});
