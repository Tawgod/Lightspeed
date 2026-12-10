import test from 'node:test';import assert from 'node:assert/strict';import {createSharedToolSession} from './tool-session-client.mjs';
const reply=(status,body)=>({status,ok:status>=200&&status<300,json:async()=>body});
function rig(tool='products',basePath='/HobbyCorner'){
 const calls=[];let session={employeeId:'7',tools:[tool],idleUntil:Date.now()+600000,expiresAt:Date.now()+900000},status=200;const c=createSharedToolSession({tool,basePath,fetchImpl:async(path,opts)=>{calls.push({path,opts});return path===basePath+'/private/session'?reply(200,{status:'AUTHENTICATED',session}):reply(status,{data:{id:'P'}})}});return {c,calls,setSession:s=>session=s,setStatus:s=>status=s};
}
test('fixed tool and root/prefix paths, no caller credentials or absolute URL',async()=>{
 for(const [tool,slug,base] of [['products','product-manager','/HobbyCorner'],['scanner','product-scanner',''],['count','inventory-counting','/HobbyCorner']]){
  const f=rig(tool,base);await assert.rejects(f.c.get('/api/hc/v1/products/P'),/SESSION_REQUIRED/);assert.equal(await f.c.check(),true);
  assert.deepEqual(await f.c.get('/api/hc/v1/products/P?variantId='),{status:200,body:{data:{id:'P'}}});
  assert.equal(f.calls[1].path,base+'/tools/'+slug+'/api/hc/v1/products/P?variantId=');
  assert.deepEqual(f.calls[1].opts,{cache:'no-store',credentials:'same-origin',redirect:'error'});
  for(const p of ['https://evil.invalid/api/hc/v1/x','/api/hc/v1/../x','/api/hc/v1/%2e%2e/x','/api/hc/v1/x%2fy','/api/hc/v1/x#y','/api/hc/v1/x//y','/api/hc/v1/x?x=bad value'])await assert.rejects(f.c.get(p),/INVALID_SHARED_PATH/);
  assert.equal(f.calls.length,2);f.c.invalidate();
 }
});
test('denial and identity/tool withdrawal clear all listeners once',async()=>{
 for(const status of [401,403,503]){const f=rig();let n=0;f.c.onSessionInvalidated(()=>n++);await f.c.check();f.setStatus(status);await assert.rejects(f.c.get('/api/hc/v1/products/P'),/SESSION_REQUIRED/);assert.equal(await f.c.check(),false);f.c.invalidate();assert.equal(n,1)}
 for(const s of [{employeeId:'8',tools:['products']},{employeeId:'7',tools:[]}]){const f=rig();await f.c.check();f.setSession(s);assert.equal(await f.c.check(),false);await assert.rejects(f.c.get('/api/hc/v1/products/P'),/SESSION_REQUIRED/)}
});
test('late response discarded after logout/invalidation and no duplicate callbacks',async()=>{
 let finish;const c=createSharedToolSession({tool:'products',fetchImpl:async p=>p==='/private/session'?reply(200,{status:'AUTHENTICATED',session:{employeeId:'7',tools:['products'],idleUntil:Date.now()+600000,expiresAt:Date.now()+900000}}):new Promise(r=>finish=r)});await c.check();const pending=c.get('/api/hc/v1/products/P');c.invalidate();finish(reply(200,{data:{id:'P'}}));await assert.rejects(pending,/SESSION_REQUIRED/);
});
test('logout uses existing shared session route and invalidates',async()=>{const f=rig();await f.c.check();await f.c.logout();assert.equal(f.calls.at(-1).path,'/HobbyCorner/private/session/logout');assert.equal(f.calls.at(-1).opts.method,'POST');assert.equal(await f.c.check(),false);assert.throws(()=>createSharedToolSession({tool:'unknown'}));assert.throws(()=>createSharedToolSession({tool:'products',basePath:'//evil'}))});

test('all existing tool routes reuse one same-origin session; no labels login',async()=>{
 const {sharedToolPaths}=await import('./tool-session-client.mjs');
 for(const [tool,slug] of Object.entries(sharedToolPaths)){const f=rig(tool);assert.equal(await f.c.check(),true);await f.c.get('/api/hc/v1/status');assert.equal(f.calls[1].path,'/HobbyCorner'+slug+'/api/hc/v1/status');f.c.invalidate()}
 assert.throws(()=>createSharedToolSession({tool:'labels'}));
});
test('concurrent checks coalesce, API calls do not add status round trips, expiry clears data',async()=>{
 let t=1000,n=0,finish;const c=createSharedToolSession({tool:'products',basePath:'/HobbyCorner',now:()=>t,fetchImpl:async p=>{n++;return p.endsWith('/private/session')?new Promise(r=>finish=r):reply(200,{data:{id:'P'}})}});
 const a=c.check(),b=c.check();assert.equal(n,1);finish(reply(200,{status:'AUTHENTICATED',session:{employeeId:'7',tools:['products'],idleUntil:2000,expiresAt:3000}}));assert.equal(await a,true);assert.equal(await b,true);await c.get('/api/hc/v1/products/P');await c.get('/api/hc/v1/products/Q');assert.equal(n,3);let cleared=0;c.onSessionInvalidated(()=>cleared++);t=2000;await assert.rejects(c.get('/api/hc/v1/products/P'),/SESSION_REQUIRED/);assert.equal(cleared,1);assert.equal(n,3);
});
test('invalid or incomplete real session response fails closed',async()=>{for(const value of [{session:{employeeId:'7',tools:['products']}},{status:'AUTHENTICATED',session:{employeeId:'7',tools:['products'],idleUntil:1,expiresAt:2}},{status:'AUTHENTICATED',session:{employeeId:'7',tools:['products'],idleUntil:Date.now()+900000,expiresAt:Date.now()+600000}}]){const c=createSharedToolSession({tool:'products',fetchImpl:async()=>reply(200,value)});assert.equal(await c.check(),false)}});

test('auth-only presentation distinguishes membership from device and session denial',async()=>{
 for(const [r,expected] of [[reply(401,{}),'SESSION_REQUIRED'],[reply(403,{}),'DEVICE_DENIED'],[reply(503,{}),'UNAVAILABLE'],[reply(200,{status:'AUTHENTICATED',session:{employeeId:'7',tools:[],idleUntil:Date.now()+600000,expiresAt:Date.now()+900000}}),'TOOL_DENIED']]){
  const c=createSharedToolSession({tool:'products',fetchImpl:async()=>r});assert.equal(await c.check(),false);assert.equal(c.getStatus(),expected)
 }
});

test('explicit mutation uses same-origin session, stable request ID; unavailable receipt does not automatically retry or discard session',async()=>{
 const f=rig();const id='10000000-0000-4000-8000-000000000001',q={operation:'product.create',requestId:id,input:{name:'Fixture',sku:'0012',retail:'12.50'}};
 await f.c.check();assert.throws(()=>f.c.mutate({...q,actor:'7'}),/INVALID_MUTATION/);assert.throws(()=>f.c.mutate({...q,operation:'customer.create'}),/INVALID_MUTATION/);
 f.setStatus(503);assert.equal((await f.c.mutate(q)).status,503);assert.equal(f.c.getStatus(),'READY');assert.equal(f.calls.length,2);
 assert.equal(f.calls[1].path,'/HobbyCorner/tools/product-manager/api/hc/v1/mutations');assert.equal(f.calls[1].opts.method,'POST');assert.deepEqual(JSON.parse(f.calls[1].opts.body),q);assert.equal(f.calls[1].opts.credentials,'same-origin');
 f.setStatus(200);await f.c.mutationStatus(id);assert.equal(f.calls[2].path,'/HobbyCorner/tools/product-manager/api/hc/v1/mutations/'+id);assert.equal(f.calls[2].opts.method,undefined);assert.equal(f.calls.length,3);f.c.invalidate();
});
