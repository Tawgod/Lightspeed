// Run only after recovering and verifying PM source and installing exact Core/Catalog files.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoreAlphaConsumer} from './core-alpha-consumer.mjs';
import {createPmCompositionFixture} from './pm-core-composition-fixture.mjs';

const productReads=f=>f.calls.filter(c=>/^\/api\/hc\/v1\/products\/[^/?]+(?:\?|$)/.test(c.url));

test('PM lookup does not automatically read an ambiguous or name-selected product; explicit variant read and preview',async()=>{
 const f=createPmCompositionFixture(), consumer=createCoreAlphaConsumer({get:f.get,environment:'test'});
 const found=await consumer.lookup({kind:'exact',namespace:'CUSTOM',value:'0001'});
 assert.equal(found.status,'AMBIGUOUS');
 assert.equal(productReads(f).length,0);
 const lookup=f.calls.at(-1); assert.equal(lookup.status,200);
 assert.equal(lookup.body.data.candidates.length,2);
 await consumer.select({productId:'P',variantId:'V'});
 const r=productReads(f).at(-1); assert.equal(r.status,200);
 assert.equal(r.body.data.productId,'P'); assert.equal(r.body.data.variantId,'V');
 assert.equal(r.body.data.sku,'0003'); assert.equal(r.body.data.retail.amount,'0.00');
 assert.equal(r.body.data.wholesale.amount,'1.2300');
 assert.deepEqual(r.body.data.identifiers.filter(x=>x.kind==='UPC').map(x=>x.value),['0004','0005']);
 assert.doesNotMatch(JSON.stringify(r.body),/canary|VENDOR-|sourceRef/);
 assert.ok(f.providerPaths.every(p=>p==='/api/2.0/products/VENDOR-P-V'));
 const before=f.calls.length;
 await consumer.stage('retail','4.25');
 const preview=await consumer.review();
 // Check the documented exact-value preview contract, without assuming internal property names.
 assert.match(JSON.stringify(preview),/0\.00/);
 assert.match(JSON.stringify(preview),/4\.25/);
 await consumer.undo();
 const undone=await consumer.review();
 assert.doesNotMatch(JSON.stringify(undone)??'',/4\.25/);
 assert.equal(f.calls.length,before,'Preview/undo must not call provider');
});

test('PM exact product selection with null variant preserves unknown and withheld monetary fields',async()=>{
 const f=createPmCompositionFixture({withholdMoney:true}), consumer=createCoreAlphaConsumer({get:f.get,environment:'test'});
 await consumer.lookup({kind:'exact',namespace:'CUSTOM',value:'0001'});
 // Existing consumer may decline an incomplete read; it must not replace missing evidence with money.
 const selected=await consumer.select({productId:'P',variantId:null});
 assert.equal(selected.retail,null); assert.equal(Object.hasOwn(selected,'wholesale'),false);
 const r=productReads(f).at(-1); assert.equal(r.status,200);
 assert.equal(r.body.complete,false); assert.equal(r.body.data.variantId,null);
 assert.equal(r.body.data.retail,null); assert.equal(Object.hasOwn(r.body.data,'wholesale'),false);
 for(const field of ['retail','wholesale']) {
   assert.throws(()=>consumer.stage(field,'9.99'),/PREVIEW_NOT_AVAILABLE/);
   let review; try {review=await consumer.review()} catch(e) {assert.ok(e instanceof Error)}
   assert.doesNotMatch(JSON.stringify(review)??'',/9\.99/);
 }
});

test('PM receives no product data on final disclosure denial or stale Catalog evidence',async()=>{
 for(const options of [{denyPhase:'disclose'},{staleEvidence:true}]) {
   const f=createPmCompositionFixture(options.staleEvidence?options:{}), consumer=createCoreAlphaConsumer({get:f.get,environment:'test'});
   await consumer.lookup({kind:'exact',namespace:'CUSTOM',value:'0001'});
   if(options.denyPhase)f.denyAt(options.denyPhase);
   await assert.rejects(consumer.select({productId:'P',variantId:'V'}),options.denyPhase?/DENIED/:/UNAVAILABLE/);
   // A denial at selection may stop earlier than a product read; either is acceptable.
   const last=f.calls.at(-1); assert.equal(last.status,options.denyPhase?403:503);
   assert.equal(last.body.data,undefined);
   assert.throws(()=>consumer.stage('retail','9.99'),/PREVIEW_NOT_AVAILABLE/);
   let review; try {review=await consumer.review()}catch(e){assert.ok(e instanceof Error)}
   assert.doesNotMatch(JSON.stringify(review)??'',/9\.99/);
 }
});
