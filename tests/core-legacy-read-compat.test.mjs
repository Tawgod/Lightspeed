import test from 'node:test';
import assert from 'node:assert/strict';
import {createLightspeedClient} from '../services/lightspeedApi.js';
import {createLightspeedTransport} from '../services/lightspeed/client.js';

test('legacy client default unchanged; opt-in shares exact read paths without redirecting writes',async()=>{
 const originalFetch=globalThis.fetch;
 const legacyCalls=[],sharedCalls=[];
 const reply=()=>new Response(JSON.stringify({data:{id:'0007',sku:'0000123'}}),{status:200});
 globalThis.fetch=async(url,options)=>{legacyCalls.push({url,options});return reply()};
 try{
  const transport=createLightspeedTransport({domain:'fictional',token:'fixture',readRetries:0,fetchImpl:async(url,options)=>{sharedCalls.push({url,options});return reply()}});
  const legacy=createLightspeedClient({domain:'fictional',token:'fixture'});
  const migrated=createLightspeedClient({domain:'fictional',token:'fixture',sharedReadTransport:transport});
  const cases=[
    ['getSale','0007','/api/2.0/sales/0007'],
    ['searchSalesByInvoiceNumber','0007','/api/2.0/search?type=sales&invoice_number=0007&page_size=20'],
    ['searchSalesByCustomer','0007','/api/2.0/search?type=sales&customer_id=0007&page_size=1000'],
    ['searchSalesByState','OPEN','/api/2.0/search?type=sales&state=OPEN&page_size=1000'],
    ['getFulfillmentsForSale','0007','/api/2.0/fulfillments?sale_id=0007'],
    ['getCustomer','0007','/api/2.0/customers/0007'],
    ['getProduct','0007','/api/2.0/products/0007'],
    ['getStoreCredit','0007','/api/2026-07/store_credits/0007']
  ];
  for(const [method,value,path] of cases){
    assert.deepEqual(await migrated[method](value),await legacy[method](value));
    assert.equal(new URL(sharedCalls.at(-1).url).pathname+new URL(sharedCalls.at(-1).url).search,path);
    assert.equal(sharedCalls.at(-1).url,legacyCalls.at(-1).url);
    assert.equal(sharedCalls.at(-1).options.method,'GET');
    assert.equal(sharedCalls.at(-1).options.redirect,'error');
  }
  const before=sharedCalls.length;
  // All requests are fictional; existing mutation methods remain on the
  // legacy adapter until individually reviewed, never on the shared reader.
  await migrated.createStoreCreditTransaction('0007',{amount:1});
  await migrated.createSale({id:'fixture'});
  await migrated.updateSale('0007',{id:'fixture'});
  assert.equal(sharedCalls.length,before);
  assert.deepEqual(legacyCalls.slice(-3).map(x=>[new URL(x.url).pathname,x.options.method]),[['/api/2026-01/store_credits/0007/transactions','POST'],['/api/2026-01/sales','POST'],['/api/2026-01/sales/0007','PUT']]);
  assert.throws(()=>createLightspeedClient({domain:'fictional',token:'fixture',sharedReadTransport:{}}));
  let sends=0;
  const failing=createLightspeedClient({domain:'fictional',token:'fixture',sharedReadTransport:createLightspeedTransport({domain:'fictional',token:'fixture',readRetries:0,fetchImpl:async()=>{sends++;return new Response('{"detail":"fictional-secret"}',{status:403})}})});
  const beforeLegacy=legacyCalls.length;
  await assert.rejects(()=>failing.getProduct('0007'),e=>!JSON.stringify(e).includes('fictional-secret'));
  assert.equal(sends,1);assert.equal(legacyCalls.length,beforeLegacy);
 }finally{globalThis.fetch=originalFetch}
});
