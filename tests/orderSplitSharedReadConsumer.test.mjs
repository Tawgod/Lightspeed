import test from 'node:test';
import assert from 'node:assert/strict';
import {createSplitSharedReadConsumer} from '../routes/orderSplit.js';
const observedAt='2026-12-01T12:00:00.000Z', source={sourceRevision:'provider-1',observedAt};
const envelope=(data,complete=true,revision='scope-1')=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision,complete,observedAt,data}});
const customer={customerId:'c1',name:'Alex Example'};
const sale={saleId:'0012',customerId:'c1',status:'pending',...source,lines:[{lineId:'0001',productId:'p1',variantId:null,quantity:'3',unit:'each'}]};
const fulfillment={fulfillmentId:'f1',saleId:'0012',status:'COMPLETE',pickedUpQuantity:'1',...source};
const make=(responses)=>{const paths=[];const consumer=createSplitSharedReadConsumer({get:async path=>{paths.push(path);return responses.shift()}});return {consumer,paths}};
test('shared search preserves same-name identities and requires explicit choice',async()=>{
 const {consumer,paths}=make([envelope([{...customer},{customerId:'c2',name:customer.name}],false)]);
 const result=await consumer.searchCustomers('Alex & Example');
 assert.deepEqual(paths,['/api/hc/v1/customers/search?q=Alex%20%26%20Example&limit=100']);
 assert.deepEqual(result.customers.map(x=>x.customerId),['c1','c2']);
 assert.equal(result.complete,false);assert.equal(result.requiresSelection,true);
});
test('customer order lookup keeps invoice zeros and excludes terminal orders without granting eligibility',async()=>{
 const {consumer,paths}=make([envelope(customer),envelope([{saleId:'0012',customerId:'c1',state:'pending',invoiceNumber:'00042'},{saleId:'0013',customerId:'c1',state:'closed'}])]);
 const r=await consumer.customerOrders('c1');
 assert.deepEqual(paths,['/api/hc/v1/customers/c1','/api/hc/v1/sales/search?customerId=c1&limit=100']);
 assert.equal(r.orders.length,1);assert.equal(r.orders[0].invoiceNumber,'00042');assert.equal(r.orders[0].eligibility,'unverified');assert.equal(r.executionEnabled,false);
});
test('rejects wrong customer and changed scope revision',async()=>{
 let {consumer}=make([envelope(customer),envelope([{saleId:'s',customerId:'c2'}])]);
 await assert.rejects(consumer.customerOrders('c1'),{code:'IDENTITY_MISMATCH'});
 ({consumer}=make([envelope(customer),envelope([] ,true,'scope-2')]));
 await assert.rejects(consumer.customerOrders('c1'),{code:'REVISION_CHANGED'});
});
test('sale-level pickup never becomes per-line fulfilled or outstanding evidence',async()=>{
 const {consumer}=make([envelope(sale),envelope([fulfillment])]);
 const r=await consumer.orderDetail('c1','0012','scope-1');
 assert.equal(r.lines[0].quantity,'3');assert.equal(r.lines[0].fulfilled,null);assert.equal(r.lines[0].outstanding,null);assert.equal(r.lines[0].lineId,'0001');assert.equal(r.executionEnabled,false);
});
test('wrong fulfillment parent and duplicate line identities are rejected',async()=>{
 let {consumer}=make([envelope(sale),envelope([{...fulfillment,saleId:'other'}])]);
 await assert.rejects(consumer.orderDetail('c1','0012','scope-1'),{code:'IDENTITY_MISMATCH'});
 ({consumer}=make([envelope({...sale,lines:[sale.lines[0],sale.lines[0]]})]));
 await assert.rejects(consumer.orderDetail('c1','0012','scope-1'),{code:'IDENTITY_MISMATCH'});
});
test('verified zero and unknown credit remain distinct',async()=>{
 const {consumer}=make([envelope({customerId:'c1',...source,balanceStatus:'VERIFIED',balance:{amount:'0.00',currency:'USD',basis:'balance'}}),envelope({customerId:'c1',...source,balanceStatus:'UNKNOWN',balance:null},false)]);
 const a=await consumer.customerCredit('c1','scope-1'),b=await consumer.customerCredit('c1','scope-1');
 assert.equal(a.amount,'0.00');assert.equal(a.status,'VERIFIED');assert.equal(b.amount,null);assert.equal(b.status,'UNKNOWN');
});
test('denial unavailable and malformed response never fall back',async()=>{
 for(const [response,code] of [[{status:401},'SESSION_REQUIRED'],[{status:403},'FORBIDDEN'],[{status:503},'READ_UNAVAILABLE'],[{status:200,body:{}},'INVALID_SHARED_RESPONSE']]){
 const {consumer,paths}=make([response]);await assert.rejects(consumer.searchCustomers('Alex'),{code});assert.equal(paths.length,1);
 }
});
test('malformed identifier rejected before request',async()=>{
 const {consumer,paths}=make([]);await assert.rejects(consumer.customerOrders('../c1'),{code:'INVALID_ID'});assert.equal(paths.length,0);
});
