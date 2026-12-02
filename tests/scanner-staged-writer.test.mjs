import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewScannerCatalogFields,createScannerStagedWriter} from '../extension/product-scanner/scanner-staged-writer.mjs';
test('only released standalone fields, literal SKU, no inferred price basis',()=>{
 const r=reviewScannerCatalogFields({name:'Kit',sku:'000123',retail:'12.50',cost:'4',upc:'000001',supplierId:'s'},{create:true,standalone:true,priceBasis:'excluding_tax'});
 assert.deepEqual(r.desired,{name:'Kit',sku:'000123',retail:'12.50'});assert.equal(r.approvalRequired,true);assert.deepEqual(r.reviewOnly.map(x=>x.field),['cost','upc','supplierId']);
 assert.equal(reviewScannerCatalogFields({retail:'12.50'},{standalone:true}).status,'REVIEW_REQUIRED');
 assert.equal(reviewScannerCatalogFields({name:'Kit'},{standalone:true,create:true}).status,'REVIEW_REQUIRED');
 assert.equal(reviewScannerCatalogFields({name:'Kit'},{standalone:false}).status,'REVIEW_REQUIRED');
});
test('existing writer receives exact staged keys and trusted context',async()=>{
 const calls=[],context={fixture:true},writer=Object.fromEntries(['execute','reconcile','restore'].map(mode=>[mode,async q=>{calls.push([mode,q]);return {state:'verified',retryAllowed:false,result:{fixture:true}}}]));
 const s=createScannerStagedWriter({writer,context});
 assert.equal((await s.execute('stage-0001')).state,'verified');
 await s.reconcile('stage-0001');await s.restore('stage-0002','stage-0001');
 assert.deepEqual(calls,[['execute',{context,domain:'catalog',requestId:'stage-0001'}],['reconcile',{context,domain:'catalog',requestId:'stage-0001'}],['restore',{context,domain:'catalog',requestId:'stage-0002',originalRequestId:'stage-0001'}]]);
 assert.equal((await s.execute({requestId:'stage-0001'})).state,'undisclosed');assert.equal(calls.length,3);
});
test('uncertain result never retries',async()=>{
 let calls=0;const writer={execute:async()=>{calls++;throw Error('lost response')},reconcile:async()=>({state:'unknown',retryAllowed:false}),restore:async()=>({state:'verified',retryAllowed:true})};
 const s=createScannerStagedWriter({writer,context:{}});
 assert.deepEqual(await s.execute('stage-0001'),{state:'unknown',retryAllowed:false});assert.equal(calls,1);
 assert.deepEqual(await s.restore('stage-0002','stage-0001'),{state:'unknown',retryAllowed:false});
});
