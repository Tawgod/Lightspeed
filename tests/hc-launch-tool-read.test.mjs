import test from 'node:test';import assert from 'node:assert/strict';import {classifyLaunchToolRead,createLaunchToolRead,validAlphaCatalogResponse} from '../services/security/hcLaunchToolRead.mjs';import {createAlphaCatalogTestGrant,createAlphaCatalogClient} from '../services/security/hcAlphaCatalogLaunchPorts.mjs';
const scope={tenant:'hobby-corner',environment:'test',site:'store',device:'pin-only',generation:'launch-v1',audience:'hc-tools'};
const route=(slug,tail,query)=>({method:'GET',path:'/HobbyCorner/tools/'+slug+'/api/hc/v1/'+tail,query,token:'A'.repeat(43)});
const detail={version:'hc.alpha.read/1',readOnly:true,revision:'hc-live-catalog-2026-10-v1',complete:false,observedAt:'2026-12-09T00:00:00.000Z',data:{productId:'P1',variantId:null,name:'Fixture'}};
test('exact routes for all three tools delegate current token and reject extra inputs, other tools and writes',async()=>{
 let calls=0;const f=createLaunchToolRead({scope,now:()=>1000,execute:async x=>{calls++;assert.equal(x.deadline,7500);assert.deepEqual(x.scope,scope);assert.equal(x.token,'A'.repeat(43));assert.equal(x.operation,'detail');return {status:'AUTHORIZED',data:detail}}});
 for(const [slug,tool] of [['product-manager','products'],['product-scanner','scanner'],['inventory-counting','count'],['special-orders','orders']]){
  const input=route(slug,'products/P1','?variantId=');
  assert.deepEqual(classifyLaunchToolRead(input.path,input.query,input.method),{tool,operation:'detail',input:{productId:'P1',variantId:null}});
  assert.equal((await f(input)).status,200);
  assert.equal((await f({...input,method:'POST'})).status,403);
  assert.equal((await f({...input,query:'?variantId=&variantId='})).status,403);
  assert.equal((await f({...input,token:''})).status,401);
 }
 assert.equal(calls,4);
 assert.deepEqual(classifyLaunchToolRead('/HobbyCorner/tools/product-scanner/api/hc/v1/catalog/lookup','?kind=SKU&value=0012','GET'),{tool:'scanner',operation:'lookup',input:{kind:'SKU',value:'0012'}});
 assert.equal(classifyLaunchToolRead('/HobbyCorner/tools/receiving/api/hc/v1/products/P1','?variantId=','GET'),null);
});
test('invalid projection, wrong target and write response denied',async()=>{const input=route('product-manager','products/P1','?variantId=');for(const [r,status] of [[{status:'DENIED'},403],[{status:'NOT_VERIFIED'},401],[{status:'UNAVAILABLE'},503],[{status:'AUTHORIZED',data:{...detail,readOnly:false}},503],[{status:'AUTHORIZED',data:{...detail,data:{...detail.data,productId:'OTHER'}}},503],[{status:'AUTHORIZED',data:{...detail,data:{...detail.data,secret:'bad'}}},503]]){const f=createLaunchToolRead({scope,execute:async()=>r});assert.equal((await f(input)).status,status)}});
test('temporary explicit designated Owner read grant is not a role, never grants writes/admin/other employee or overrides assigned policy',()=>{
 let now=1000;const e={HC_LAUNCH_PIN_ONLY:'true',HC_LAUNCH_ALPHA_CATALOG_ENABLED:'true',HC_LAUNCH_ALPHA_CATALOG_OWNER_TEST:'true',HC_OWNER_TIMECLOCK_EMPLOYEE_ID:'42',HC_LAUNCH_ALPHA_CATALOG_TEST_UNTIL:new Date(2000).toISOString()};
 const g=createAlphaCatalogTestGrant({environment:e,now:()=>now}),p={tools:[],operations:[]};
 const q={employeeId:'42',permissions:p,tool:'products',operation:'lookup'};
 assert.equal(g.allow(q),true);assert.deepEqual(g.visibleTools('42',p),['products','scanner','count','receiving']);
 for(const v of [{...q,employeeId:'43'},{...q,operation:'write'},{...q,tool:'settings'},{...q,permissions:{tools:['products'],operations:['restriction']}}])assert.equal(g.allow(v),false);
 now=2000;assert.equal(g.allow(q),false);
});
test('canonical Core client exact HTTPS destination and no caller credential forwarding',async()=>{
 const e={RAILWAY_PROJECT_ID:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',RAILWAY_ENVIRONMENT_ID:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',RAILWAY_SERVICE_ID:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5',HC_CORE_ALPHA_READ_TOKEN:'a'.repeat(64)};
 let calls=0;const client=createAlphaCatalogClient({environment:e,fetchImpl:async(u,o)=>{calls++;assert.equal(u,'https://lightspeed-api-production-c087.up.railway.app/internal/hc/core/alpha-catalog/v1');assert.equal(o.redirect,'error');assert.equal(o.headers.authorization,'Bearer '+e.HC_CORE_ALPHA_READ_TOKEN);assert.deepEqual(JSON.parse(o.body),{operation:'detail',input:{productId:'P1',variantId:null}});return new Response(JSON.stringify(detail),{headers:{'content-type':'application/json','cache-control':'no-store'}})}});
 assert.deepEqual(await client.read({operation:'detail',input:{productId:'P1',variantId:null},token:'not forwarded'}),detail);
 await assert.rejects(()=>client.read({operation:'write',input:{}}));assert.equal(calls,1);
});

test('customer reads never cross into catalog tools; references are literal and scope checked',()=>{
 const base='/HobbyCorner/tools/';
 for(const slug of ['product-manager','product-scanner','inventory-counting'])assert.equal(classifyLaunchToolRead(base+slug+'/api/hc/v1/customers/search','?q=Fixture','GET'),null);
 assert.deepEqual(classifyLaunchToolRead(base+'special-orders/api/hc/v1/customers/search','?q=Fixture','GET'),{tool:'orders',operation:'customerSearch',input:{query:'Fixture'}});
 assert.deepEqual(classifyLaunchToolRead(base+'product-manager/api/hc/v1/suppliers','','GET'),{tool:'products',operation:'references',input:{kind:'suppliers'}});
 assert.equal(classifyLaunchToolRead(base+'inventory-counting/api/hc/v1/suppliers','','GET'),null);
 assert.equal(validAlphaCatalogResponse({...detail,data:[{customerId:'C1',first_name:'Fixture',secret:'no'}]},{operation:'customerSearch'}),false);
 assert.equal(validAlphaCatalogResponse({...detail,data:[{customerId:'C1',first_name:'Fixture'}]},{operation:'customerSearch'}),true);
 assert.equal(validAlphaCatalogResponse({...detail,data:{...detail.data,supplierLinks:[{supplierId:'S1',cost:{amount:'0',currency:'USD',basis:'supplier_price'}}]}},{operation:'detail',input:{productId:'P1',variantId:null}}),true);
 const g=createAlphaCatalogTestGrant({environment:{HC_LAUNCH_PIN_ONLY:'true',HC_LAUNCH_ALPHA_CATALOG_ENABLED:'true',HC_LAUNCH_ALPHA_CATALOG_OWNER_TEST:'true',HC_OWNER_TIMECLOCK_EMPLOYEE_ID:'42',HC_LAUNCH_ALPHA_CATALOG_TEST_UNTIL:new Date(2000).toISOString(),HC_LAUNCH_ALPHA_WRITE_ENABLED:'true',HC_LAUNCH_ALPHA_WRITE_TEST_UNTIL:new Date(2000).toISOString()},now:()=>1000});
 const q={employeeId:'42',permissions:{tools:[],operations:[]},operation:'customerSearch'};
 assert.equal(g.allow({...q,tool:'orders'}),true);assert.equal(g.allow({...q,tool:'products'}),false);
});
