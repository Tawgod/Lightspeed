import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSplitReadReview, simulateSplitPickup, renderSplitFixture, createSplitFixtureRouter } from '../routes/orderSplit.js';

const fixture = () => buildSplitReadReview({
 mode:'fixture',complete:true,selectedCustomerId:'c1',
 customers:[{customerId:'c1',displayName:'Example'},{customerId:'c2',displayName:'Example'}],
 orders:[{saleId:'0012',customerId:'c1',state:'pending',lines:[
 {lineId:'l1',productId:'p1',ordered:3,fulfilled:1,outstanding:2,quantityEvidence:'verified'},
 {lineId:'l2',productId:'p2',ordered:2,fulfilled:0,outstanding:2,quantityEvidence:'verified'}
 ]},{saleId:'0013',customerId:'c2',state:'pending',lines:[]}]
});
test('partial pickup preserves base, fulfilled quantity and unrelated lines',()=>{
 const review=fixture(), before=JSON.stringify(review);
 const result=simulateSplitPickup(review,'0012',[{lineId:'l1',quantity:1}]);
 assert.equal(result.baseSaleId,'0012');
 assert.deepEqual(result.checkoutLines,[{sourceLineId:'l1',productId:'p1',quantity:1}]);
 assert.equal(result.remaining[0].fulfilled,1);
 assert.equal(result.remaining[0].outstanding,1);
 assert.equal(result.remaining[1].outstanding,2);
 assert.equal(result.destinationSaleId,null);
 assert.equal(result.executionEnabled,false);
 assert.equal(JSON.stringify(review),before);
});
test('rejects selecting fulfilled quantity, invalid units or other customer sale',()=>{
 for(const quantity of [3,0,-1,0.5,NaN,'1']) assert.throws(()=>simulateSplitPickup(fixture(),'0012',[{lineId:'l1',quantity}]));
 assert.throws(()=>simulateSplitPickup(fixture(),'0013',[{lineId:'l1',quantity:1}]));
});
test('rejects duplicate lines and full pickup',()=>{
 assert.throws(()=>simulateSplitPickup(fixture(),'0012',[{lineId:'l1',quantity:1},{lineId:'l1',quantity:1}]));
 assert.throws(()=>simulateSplitPickup(fixture(),'0012',[{lineId:'l1',quantity:2},{lineId:'l2',quantity:2}]),/Recall/);
});
test('incomplete or actual evidence cannot enter simulation',()=>{
 for(const changes of [{mode:'actual'},{complete:false},{executionEnabled:true}]) assert.throws(()=>simulateSplitPickup({...fixture(),...changes},'0012',[{lineId:'l1',quantity:1}]));
});
test('unknown quantity on unselected base line blocks simulation',()=>{
 const review=fixture();review.selectedCustomer.orders[0].lines[1].quantityStatus='unknown';
 assert.throws(()=>simulateSplitPickup(review,'0012',[{lineId:'l1',quantity:1}]),/Unknown/);
});
test('embedded fixture contains no network or navigation primitive',()=>{
 const html=renderSplitFixture();
 assert.match(html,/FICTIONAL TEST/);
 assert.match(html,/Simulate Partial Pickup/);
 assert.match(html,/Customer name/);
 assert.ok(!/\b(?:fetch|postMessage|XMLHttpRequest|localStorage)\s*\(|location\.(?:assign|replace)|window\.open/.test(html));
});
test('fixture route explicitly disabled by default',()=>{
 const invoke=(router)=>{const handler=router.stack.find(x=>x.route?.path==='/fixture').route.stack[0].handle;let status=200,body=null;const res={set(){return this},status(n){status=n;return this},end(){return this},type(){return this},send(s){body=s;return this}};handler({},res);return {status,body}};
 assert.deepEqual(invoke(createSplitFixtureRouter()),{status:404,body:null});
 assert.equal(invoke(createSplitFixtureRouter({enabled:'true'})).status,404);
 assert.match(invoke(createSplitFixtureRouter({enabled:true})).body,/FICTIONAL TEST/);
});
