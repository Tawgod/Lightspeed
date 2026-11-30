import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSplitReadReview } from '../routes/orderSplit.js';

const line = {lineId:'001',productId:'product-a',ordered:3,fulfilled:1,outstanding:2,quantityEvidence:'verified'};
const customer = (customerId,displayName) => ({customerId,displayName});
const order = (saleId,customerId,state='pending',lines=[line]) => ({saleId,customerId,state,invoiceNumber:saleId,lines});
const fixture = () => ({
  mode:'fixture', complete:true,
  customers:[customer('c1','Jamie Smith'),customer('c2','Jamie Smith'),customer('c3','Alex Brown')],
  orders:[order('0012','c1'),order('0013','c1'),order('0014','c1'),order('0020','c2'),order('0030','c3','closed')],
  credits:[{customerId:'c1',status:'verified',amount:'0.00',currency:'USD'}]
});
test('name search retains distinct customers and excludes closed orders',()=>{
  const r=buildSplitReadReview({...fixture(),query:'smith'});
  assert.equal(r.customers.length,2);
  assert.equal(r.suggestions.length,1);
  assert.equal(r.suggestions[0].customerId,'c1');
  assert.equal(r.suggestions[0].orderCount,3);
  assert.equal(buildSplitReadReview(fixture()).customers.find(c=>c.customerId==='c3').orders.length,0);
});
test('explicit selected base and subset preserve unselected sale',()=>{
  const r=buildSplitReadReview({...fixture(),selectedCustomerId:'c1',selectedSaleIds:['0012','0014'],baseSaleId:'0012'});
  assert.deepEqual(r.combinePreview.selectedSaleIds,['0012','0014']);
  assert.deepEqual(r.combinePreview.unselectedSaleIds,['0013']);
  assert.equal(r.combinePreview.readyForReview,true);
  assert.equal(r.combinePreview.executionEnabled,false);
});
test('same-name customers cannot be combined',()=>{
  assert.throws(()=>buildSplitReadReview({...fixture(),selectedCustomerId:'c1',selectedSaleIds:['0012','0020'],baseSaleId:'0012'}),/eligible order/);
});
test('duplicate selection and unselected base rejected',()=>{
  assert.throws(()=>buildSplitReadReview({...fixture(),selectedCustomerId:'c1',selectedSaleIds:['0012','0012']}),/Duplicate/);
  assert.throws(()=>buildSplitReadReview({...fixture(),selectedCustomerId:'c1',selectedSaleIds:['0012'],baseSaleId:'0013'}),/Base order/);
});
test('verified zero credit differs from unknown',()=>{
  const a=buildSplitReadReview({...fixture(),selectedCustomerId:'c1'});
  assert.deepEqual(a.credit,{status:'verified',amount:'0.00',currency:'USD'});
  const b=buildSplitReadReview({...fixture(),selectedCustomerId:'c2'});
  assert.deepEqual(b.credit,{status:'unknown',amount:null,currency:null});
});
test('contradictory quantities are unknown and block combine review',()=>{
  const f=fixture(); f.orders[0].lines=[{...line,outstanding:3}];
  const r=buildSplitReadReview({...f,selectedCustomerId:'c1',selectedSaleIds:['0012','0013'],baseSaleId:'0012'});
  assert.equal(r.selectedCustomer.orders[0].lines[0].outstanding,null);
  assert.equal(r.combinePreview.readyForReview,false);
});
test('incomplete coverage cannot establish ready review',()=>{
  const r=buildSplitReadReview({...fixture(),complete:false,selectedCustomerId:'c1',selectedSaleIds:['0012','0013'],baseSaleId:'0012'});
  assert.equal(r.complete,false);
  assert.equal(r.combinePreview.readyForReview,false);
});
test('actual and implicit modes fail closed',()=>{
  assert.throws(()=>buildSplitReadReview({...fixture(),mode:'actual'}),/not admitted/);
  assert.throws(()=>buildSplitReadReview({...fixture(),mode:undefined}),/not admitted/);
});
test('unlinked and duplicate source records rejected',()=>{
  const f=fixture();
  assert.throws(()=>buildSplitReadReview({...f,orders:[order('0012','missing')]}),/identity/);
  assert.throws(()=>buildSplitReadReview({...f,orders:[f.orders[0],f.orders[0]]}),/duplicate/);
});
