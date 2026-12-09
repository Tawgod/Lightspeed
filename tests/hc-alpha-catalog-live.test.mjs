import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {createAlphaCatalogRead,createAlphaCatalogMount,hcAlphaCatalogPath} from '../services/lightspeed/hcAlphaCatalogRead.mjs';
const row={id:'P1',family_id:'F1',variant_name:'Fixture kit',active:{in_store:true},codes:[{type:'CUSTOM',code:'0012'},{type:'UPC',code:'012345678905'}],prices:{price_excluding_tax:'12.50'},private_field:'not released'};
const family={id:'F1',classification:'STANDARD',products:[{id:'P1'}],description:'Fixture description'};
function fake(){const calls=[];let p=structuredClone(row),f=structuredClone(family);return {calls,change(x,y){p=x;f=y},fetchImpl:async(u,o)=>{calls.push(u);assert.equal(o.method,'GET');assert.equal(o.redirect,'error');const path=new URL(u).pathname;assert.equal(new URL(u).hostname,'fictional.retail.lightspeed.app');return new Response(JSON.stringify({data:path.endsWith('/family')?f:path.endsWith('/products/P1')?p:[p]}))}}}
test('read-only actual-version lookup preserves exact strings, candidate limits, verifies family membership and projects safe fields',async()=>{
 const f=fake(),r=createAlphaCatalogRead({domain:'fictional',token:'fixture',currency:'USD',fetchImpl:f.fetchImpl});
 const lookup=await r.read({operation:'lookup',input:{kind:'SKU',value:'0012'}});
 assert.equal(lookup.complete,false);assert.deepEqual(lookup.data,{status:'CANDIDATES',complete:false,candidates:[{productId:'P1',variantId:null,name:'Fixture kit',active:true}]});
 assert.ok(f.calls[0].endsWith('/api/2026-10/products?sku=0012'));
 assert.equal((await r.read({operation:'lookup',input:{kind:'SKU',value:'12'}})).data.status,'INCOMPLETE');
 const selection=await r.read({operation:'selection',input:{productId:'P1',variantId:null}});assert.equal(selection.data.status,'VERIFIED_SELECTION');
 const detail=await r.read({operation:'detail',input:{productId:'P1',variantId:null}});assert.equal(detail.complete,false);assert.equal(detail.data.sku,'0012');assert.deepEqual(detail.data.retail,{amount:'12.50',currency:'USD',basis:'price_excluding_tax'});assert.ok(!JSON.stringify(detail).includes('private_field'));assert.ok(!Object.hasOwn(detail.data,'wholesale'));
 assert.equal(await r.probe(),'PASS');assert.equal(await r.probeLookup(),'PASS');
 f.change({...row,codes:[{type:'CUSTOM',code:null}]},family);const partial=await r.read({operation:'detail',input:{productId:'P1',variantId:null}});assert.equal(partial.data.name,'Fixture kit');assert.equal(Object.hasOwn(partial.data,'identifiers'),false);assert.equal(await r.probe(),'PASS_DETAIL_CODES_PARTIAL');f.change(row,family);
 await assert.rejects(()=>r.read({operation:'write',input:{productId:'P1'}}));await assert.rejects(()=>r.read({operation:'detail',input:{productId:'P1',variantId:'P1'}}));
 f.change(row,{...family,classification:'VARIANT'});assert.equal((await r.read({operation:'detail',input:{productId:'P1',variantId:'P1'}})).data.variantId,'P1');
 f.change(row,{...family,products:[{id:'OTHER'}]});await assert.rejects(()=>r.read({operation:'detail',input:{productId:'P1',variantId:null}}));
});
test('literal HTTP route requires separate service credential, denies browser/cookie/writes, preserves legacy route and default-off',async t=>{
 const env={RAILWAY_PROJECT_ID:'f7e91de7-43f6-472e-b4ca-46b0623f8e0e',RAILWAY_ENVIRONMENT_ID:'c562fbb2-8431-4beb-834d-6938b3a2ad10',RAILWAY_SERVICE_ID:'ed2adc5f-686b-4cc7-98d8-15e50b4efe95',HC_CORE_ALPHA_READ_ENABLED:'true',HC_CORE_ALPHA_READ_TOKEN:'a'.repeat(64),LIGHTSPEED_DOMAIN:'fictional',LIGHTSPEED_TOKEN:'fixture'};
 const f=fake(),m=createAlphaCatalogMount({environment:env,fetchImpl:f.fetchImpl});
 const server=createServer((q,s)=>void m.handle(q,s,()=>s.end('legacy fixture')));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close()});
 const base='http://127.0.0.1:'+server.address().port,p=base+hcAlphaCatalogPath;
 const body=JSON.stringify({operation:'detail',input:{productId:'P1',variantId:null}});
 const send=(headers={},b=body)=>fetch(p,{method:'POST',headers:{'content-type':'application/json',...headers},body:b});
 assert.equal(await (await fetch(base+'/legacy')).text(),'legacy fixture');assert.equal((await fetch(p)).status,405);
 assert.equal((await send()).status,403);assert.equal((await send({authorization:'Bearer '+'b'.repeat(64)})).status,403);
 const headers={authorization:'Bearer '+env.HC_CORE_ALPHA_READ_TOKEN};
 assert.equal((await send({...headers,cookie:'x=y'})).status,403);
 assert.equal((await send({...headers,origin:'https://example.invalid'})).status,403);
 assert.equal((await send(headers,JSON.stringify({operation:'write',input:{}}))).status,400);assert.equal(f.calls.length,0);
 const health=await send(headers,JSON.stringify({operation:'connection',input:{}}));assert.equal(health.status,200);assert.deepEqual(await health.json(),{status:'READY',profile:'hc-alpha-catalog-read/1'});assert.equal(f.calls.length,0);
 const result=await send(headers);assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'no-store');assert.equal((await result.json()).data.productId,'P1');
 assert.equal(createAlphaCatalogMount({environment:{...env,HC_CORE_ALPHA_READ_ENABLED:'false'}}).ready,false);
});

test('bounded SKU candidate accepts a direct product response and unrelated malformed codes without claiming uniqueness',async()=>{
 const p={...row,codes:[{type:'CUSTOM',code:'0012'},{type:'UPC',code:null}]};
 const r=createAlphaCatalogRead({domain:'fictional',token:'fixture',fetchImpl:async(u,o)=>{const x=new URL(u);return new Response(JSON.stringify({data:x.pathname.endsWith('/family')?family:p}))}});
 const v=await r.read({operation:'lookup',input:{kind:'SKU',value:'0012'}});assert.equal(v.data.status,'CANDIDATES');assert.equal(v.complete,false);assert.equal(v.data.candidates[0].productId,'P1');
});

test('reference and customer reads use exact scoped projections and supplier-specific costs, never a guessed wholesale',async()=>{
 const supplier='10000000-0000-4000-8000-000000000001',brand='10000000-0000-4000-8000-000000000002',category='10000000-0000-4000-8000-000000000003';
 const customer={id:'C1',first_name:'Fixture',last_name:'Customer',email:'fixture@example.invalid',phone:'1234567',private_note:'withheld'};
 const p={...row,suppliers:[{supplier_id:supplier,code:'0007',price:'0.00'}]},f={...family,brand_id:brand,category_id:category};
 const calls=[];
 const reader=createAlphaCatalogRead({domain:'fictional',token:'fixture',currency:'USD',fetchImpl:async(u,o)=>{
  const x=new URL(u);calls.push(x);assert.equal(o.method,'GET');
  let data;
  if(x.pathname.endsWith('/products/P1'))data=p;
  else if(x.pathname.endsWith('/family'))data=f;
  else if(x.pathname.endsWith('/suppliers'))data=[{id:supplier,name:'Fixture supplier',secret:'withheld'}];
  else if(x.pathname.endsWith('/customers/C1'))data=customer;
  else if(x.pathname.endsWith('/search')){assert.equal(x.searchParams.get('type'),'customers');data=[customer];}
  else throw Error('UNEXPECTED_ENDPOINT');
  return new Response(JSON.stringify({data}));
 }});
 const detail=await reader.read({operation:'detail',input:{productId:'P1',variantId:null}});assert.equal(detail.data.brandId,brand);assert.equal(detail.data.categoryId,category);assert.deepEqual(detail.data.supplierLinks,[{supplierId:supplier,supplierCode:'0007',cost:{amount:'0',currency:'USD',basis:'supplier_price'}}]);assert.equal(detail.complete,false);
 const refs=await reader.read({operation:'references',input:{kind:'suppliers'}});assert.deepEqual(refs.data,[{id:supplier,name:'Fixture supplier'}]);assert.equal(refs.complete,true);
 const search=await reader.read({operation:'customerSearch',input:{query:'Fixture Customer'}});assert.equal(search.complete,false);assert.deepEqual(search.data,[{customerId:'C1',first_name:'Fixture',last_name:'Customer',email:'fixture@example.invalid',phone:'1234567'}]);
 assert.deepEqual((await reader.read({operation:'customerDetail',input:{customerId:'C1'}})).data,search.data[0]);assert.ok(!JSON.stringify(search).includes('withheld'));
 await assert.rejects(()=>reader.read({operation:'references',input:{kind:'../customers'}}));await assert.rejects(()=>reader.read({operation:'customerSearch',input:{query:'x'}}));await assert.rejects(()=>reader.read({operation:'customerDetail',input:{customerId:'C2'}}));
});
