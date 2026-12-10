import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {createPublicMounts} from './public-mounts.mjs';import {pmMutationIntent} from './native-pm-writes.mjs';
const p='10000000-0000-4000-8000-000000000001',s='10000000-0000-4000-8000-000000000002',ref='10000000-0000-4000-8000-000000000003';
const d={productId:p,variantId:null,complete:false,name:'Fixture',sku:'0007',description:'Original',brandId:null,categoryId:ref,retail:{amount:'0.00',currency:'USD',basis:'price_excluding_tax'},identifiers:[{kind:'CUSTOM',value:'0007'},{kind:'UPC',value:'000123'}],supplierLinks:[{supplierId:s,supplierCode:'0012',cost:{amount:'0',currency:'USD',basis:'supplier_price'}}]};
test('exact positive partial evidence supports typed individual effects without upgrading complete',()=>{
 for(const [field,value,operation,before] of [['name','New','product.name','Fixture'],['retail','1.50','product.retail','0.00'],['sku','0008','product.sku','0007'],['description',null,'product.description','Original'],['brandId',ref,'product.brand',null],['categoryId',null,'product.category',ref],['identifiers',[{kind:'CUSTOM',value:'0007'}],'product.codes',d.identifiers]]){
  assert.deepEqual(pmMutationIntent(d,field,value),{operation,input:{productId:p,variantId:null,before,value}});
 }
 assert.deepEqual(pmMutationIntent(d,'supplier',{code:'0012',price:'2.00'},s),{operation:'product.supplier',input:{productId:p,variantId:null,supplierId:s,before:{code:'0012',price:'0'},value:{code:'0012',price:'2.00'}}});
 assert.equal(d.complete,false);assert.equal(d.retail.amount,'0.00');
});
test('missing evidence, unscoped cost, wrong price basis, unknown references and variant family edits denied',()=>{
 const missing={...d};delete missing.brandId;
 for(const [row,field,value,supplier] of [[missing,'brandId',ref],[{...d,retail:undefined},'retail','1'],[{...d,retail:{...d.retail,basis:'supplier_price'}},'retail','1'],[d,'retail','0'],[d,'retail','-1'],[d,'retail','00.1'],[d,'wholesale','1'],[{...d,identifiers:undefined},'sku','0008'],[d,'identifiers',[]],[d,'identifiers',[{kind:'GTIN',value:'00'}]],[{...d,variantId:p},'name','New'],[{...d,variantId:p},'categoryId',null],[d,'categoryId','unknown'],[d,'supplier',{code:null,price:'1'},ref],[{...d,supplierLinks:[{supplierId:s}]},'supplier',{code:null,price:'1'},s]])assert.throws(()=>pmMutationIntent(row,field,value,supplier),undefined,field);
});
test('all exact reviewed mounts build and native scripts parse without adding separate auth or form actions',()=>{
 const mounts=createPublicMounts();assert.equal(mounts.size,18);
 const pm=mounts.get('/tools/product-manager/'),orders=mounts.get('/tools/special-orders/');
 for(const {body,csp} of [pm,orders]){
  assert.doesNotMatch(csp,/unsafe-inline|unsafe-eval/);
  assert.match(csp,/form-action 'none'/);
  for(const m of body.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(m[1]);
 }
 assert.match(pm.body,/function pmMutationIntent/);assert.match(pm.body,/Review & create in Lightspeed/);assert.match(pm.body,/mutate:session.mutate/);
 assert.match(orders.body,/hc-order-new-product/);assert.match(orders.body,/function connectOrdersSelection/);assert.match(orders.body,/Order (?:records and order saving are|saving is) not yet connected/i);
 assert.match(orders.body,/hc:customer-created/);assert.match(orders.body,/hc:product-created/);
});
