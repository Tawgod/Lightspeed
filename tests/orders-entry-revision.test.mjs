import test from 'node:test';
import assert from 'node:assert/strict';
import {createSpecialOrdersDraft} from '../special-orders-alpha-ui.mjs';
import {createOrdersEntryReadDispatch} from '../orders-entry-core-reads.mjs';
const now=Date.parse('2026-12-08T16:00:00.000Z'),observedAt=new Date(now).toISOString();
test('operational draft learns first admitted revision and keeps staged lines when product selection resets',async()=>{
 const calls=[];let rev='policy1';
 const d=createSpecialOrdersDraft({scopeRevision:null,learnRevisionFromRead:true,dispatch:async q=>{
  calls.push(q.operation);
  let value=q.operation==='customerSearch'?[{customerId:'c1',name:'Customer'}]:{status:q.operation==='productSelection'?'VERIFIED_SELECTION':'EXACT_UNIQUE',complete:true,candidates:[{productId:'p1',variantId:null,name:'Product',active:true}]};
  return {status:200,body:{revision:rev,observedAt,coverage:'COMPLETE',value}};
 }});
 assert.equal(d.getScopeRevision(),null);await d.searchCustomer('Customer');assert.equal(d.getScopeRevision(),'policy1');d.chooseCustomer('c1');await d.searchProduct('0007','SKU');await d.chooseProduct('p1',null);d.addItem(2,'','SPECIAL_ORDER');
 await d.searchProduct('0007','SKU');await d.chooseProduct('p1',null);d.clearProductSelection();assert.equal(d.state().product,null);assert.equal(d.state().items.length,1);assert.equal(d.state().customer.customerId,'c1');
 rev='policy2';await assert.rejects(d.searchProduct('0007','SKU'));assert.equal(d.state().customer,null);assert.equal(d.state().items.length,0);
});
test('read adapter invalidates shared client on scope revision drift and never returns stale rows',async()=>{
 let rev='r1',status='READY',calls=0;
 const client={getStatus:()=>status,invalidate:()=>{status='UNAVAILABLE'},get:async()=>{calls++;return {status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:rev,complete:true,observedAt,data:{status:'NO_MATCH',complete:true,candidates:[]}}}}};
 const d=createOrdersEntryReadDispatch({client,releasedOperations:['catalog.lookup'],clock:()=>now}),q={operation:'productLookup',method:'GET',input:{value:'0007'}};
 assert.equal((await d(q)).status,200);rev='r2';assert.equal((await d(q)).status,401);assert.equal(status,'UNAVAILABLE');assert.equal((await d(q)).status,401);assert.equal(calls,2);
});

test('catalog-only lookup, exact selection and detail work without customer; order item cannot be added',async()=>{
 const calls=[];
 const d=createSpecialOrdersDraft({scopeRevision:null,learnRevisionFromRead:true,allowCatalogWithoutCustomer:true,dispatch:async q=>{
  calls.push(q.operation);
  const value=q.operation==='productDetail'?{productId:'p1',variantId:null,name:'Product',sku:'0007'}:{status:q.operation==='productSelection'?'VERIFIED_SELECTION':'EXACT_UNIQUE',complete:true,candidates:[{productId:'p1',variantId:null,name:'Product',active:true}]};
  return {status:200,body:{revision:'r1',observedAt,coverage:'COMPLETE',value}};
 }});
 await d.searchProduct('0007','SKU');await d.chooseProduct('p1',null);assert.equal((await d.loadProductDetail()).value.sku,'0007');assert.throws(()=>d.addItem(1,'','SPECIAL_ORDER'));assert.equal(d.state().items.length,0);assert.deepEqual(calls,['productLookup','productSelection','productDetail']);
});
