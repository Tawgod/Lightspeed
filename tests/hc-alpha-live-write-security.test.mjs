import test from 'node:test';import assert from 'node:assert/strict';
import {classifyAlphaWrite,decodeBrowserAlphaWrite,validAlphaWriteResult} from '../services/security/hcAlphaWriteContract.mjs';
import {createLaunchToolWrite} from '../services/security/hcLaunchToolWrite.mjs';
import {createAlphaCatalogTestGrant,createAlphaWriteClient} from '../services/security/hcAlphaCatalogLaunchPorts.mjs';
const id='10000000-0000-4000-8000-000000000002',providerId='10000000-0000-4000-8000-000000000003';
const path='/HobbyCorner/tools/product-manager/api/hc/v1/mutations',token='a'.repeat(43),scope={tenant:'hobby-corner',environment:'test',site:'store',device:'pin-only',generation:'launch-v1',audience:'hc-tools'};
const body=JSON.stringify({operation:'product.create',requestId:id,input:{name:'Fixture',sku:'0012',retail:'12.50'}});
const verified={state:'verified',retryAllowed:false,result:{requestId:id,providerId,revision:'alpha2-'+'a'.repeat(64)}};
test('literal exact mutation routing rejects actor injection, wrong tool/method and verifies receipt',async()=>{
 let calls=0;const fn=createLaunchToolWrite({scope,now:()=>1000,execute:async x=>{calls++;assert.equal(x.token,token);assert.equal(x.requestId,id);assert.equal(Object.hasOwn(x,'actor'),false);return {status:'AUTHORIZED',data:verified}}});
 const q={method:'POST',path,query:'',token,body};
 assert.equal((await fn({...q,token:''})).status,401);
 assert.equal((await fn({...q,body:JSON.stringify({...JSON.parse(body),actor:'42'})})).status,400);
 assert.equal((await fn({...q,method:'GET'})).status,403);
 assert.equal((await fn({...q,path:path.replace('product-manager','special-orders')})).status,200);
 assert.equal((await fn(q)).status,200);
 assert.equal((await fn({...q,method:'GET',path:path+'/'+id,body:''})).status,200);assert.equal(calls,3);
 assert.equal(validAlphaWriteResult({...verified,result:{...verified.result,requestId:providerId}},id),false);
});
test('write test grant requires explicit separate flag and expires, no other staff or admin grant',()=>{
 let t=1000;const e={HC_LAUNCH_PIN_ONLY:'true',HC_LAUNCH_ALPHA_CATALOG_ENABLED:'true',HC_LAUNCH_ALPHA_CATALOG_OWNER_TEST:'true',HC_OWNER_TIMECLOCK_EMPLOYEE_ID:'42',HC_LAUNCH_ALPHA_CATALOG_TEST_UNTIL:new Date(5000).toISOString(),HC_LAUNCH_ALPHA_WRITE_TEST_UNTIL:new Date(2000).toISOString(),HC_LAUNCH_ALPHA_WRITE_ENABLED:'true'};
 const g=createAlphaCatalogTestGrant({environment:e,now:()=>t}),q={employeeId:'42',permissions:{tools:[],operations:[]},tool:'orders',operation:'customer.create'};
 assert.equal(g.allowWrite(q),true);assert.ok(g.visibleTools('42',q.permissions).includes('orders'));assert.equal(g.allowWrite({...q,employeeId:'43'}),false);assert.equal(g.allowWrite({...q,operation:'payment'}),false);assert.equal(g.allowWrite({...q,tool:'settings'}),false);
 assert.equal(g.allowWrite({...q,permissions:{tools:['orders'],operations:[]}}),false);
 t=2000;assert.equal(g.allowWrite(q),false);assert.equal(g.visibleTools('42',q.permissions).includes('orders'),false);
});
test('write client uses distinct fixed service credential, no browser token or vendor endpoint',async()=>{
 const e={RAILWAY_PROJECT_ID:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',RAILWAY_ENVIRONMENT_ID:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',RAILWAY_SERVICE_ID:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5',HC_CORE_ALPHA_WRITE_TOKEN:'a'.repeat(64),HC_CORE_ALPHA_READ_TOKEN:'b'.repeat(64)};
 const client=createAlphaWriteClient({environment:e,fetchImpl:async(u,o)=>{assert.equal(u,'https://lightspeed-api-production-c087.up.railway.app/internal/hc/core/alpha-write/v1');assert.equal(o.headers.authorization,'Bearer '+e.HC_CORE_ALPHA_WRITE_TOKEN);const b=JSON.parse(o.body);assert.equal(b.actor,'42');assert.equal(b.token,undefined);return new Response(JSON.stringify(verified),{headers:{'content-type':'application/json','cache-control':'no-store'}})}});
 assert.deepEqual(await client.execute({actor:'42',tool:'products',operation:'product.create',requestId:id,input:JSON.parse(body).input,token}),verified);
});
