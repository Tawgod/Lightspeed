import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
// Execute the exact feature block without starting the application or loading a database.
const source=readFileSync(new URL('../special-orders.js',import.meta.url),'utf8');
const start=source.indexOf('export function createUnifiedOrdersAlphaConsumer');
const end=source.indexOf('// Pure feature settings helpers',start);
assert.ok(start>=0&&end>start);
const {alpha,coreServices}=vm.compileFunction(source.slice(start,end).replace(/^export function /gm,'function ')+'\nreturn {alpha:createUnifiedOrdersAlphaConsumer,coreServices:createUnifiedOrdersCoreReadServices};')();
const stamp='2026-12-01T12:00:00.000Z';
const base={version:'hc.alpha.read/1',readOnly:true};
const ok=(data,patch={})=>({status:200,body:{...base,revision:'r1',complete:true,observedAt:stamp,data,...patch}});
const error=(status,code)=>({status,body:{...base,error:{code}}});
function setup(response, authorize=async()=>true){
 const seen=[];
 const services=coreServices({scopeRevision:'r1',sharedGet:async(ctx,request)=>{seen.push(request);return typeof response==='function'?response():response}});
 const dispatch=alpha({scope:{environment:'isolated-alpha'},session:async()=>({opaque:true}),authorize,services});
 return {seen,read:(operation,input)=>dispatch.dispatch({operation,method:'GET',request:{},input}),dispatch};
}
const cases=[
 ['customerSearch',{q:'Fixture'},[{customerId:'001',name:'Fixture'}],'/api/hc/v1/customers/search',v=>assert.equal(v[0].customerId,'001')],
 ['customerCredit',{id:'001'},{customerId:'001',balanceStatus:'VERIFIED',balance:{amount:'0.00',currency:'USD',basis:'credit'},sourceRevision:'s1',observedAt:stamp},'/api/hc/v1/customers/001/credit',v=>assert.equal(v.balance.amount,'0.00')],
 ['productSearch',{q:'Kit'},{status:'CANDIDATES',complete:true,candidates:[{productId:'P',variantId:null,name:'Kit'}]},'/api/hc/v1/catalog/search',v=>assert.equal(v.candidates[0].productId,'P')],
 ['productInventory',{id:'P',variantId:null},{productId:'P',variantId:null,quantity:'0',outletId:'O',unit:'each',asOf:stamp},'/api/hc/v1/inventory/products/P',v=>assert.equal(v.quantity,'0')],
 ['supplierList',{},[{id:'S',name:'Supplier'}],'/api/hc/v1/suppliers',v=>assert.equal(v[0].id,'S')],
 ['poReceipt',{id:'PO'},{poId:'PO',supplierId:'S',outletId:'O',status:'OPEN',sourceRevision:'s1',observedAt:stamp,lines:[{lineId:'L',productId:'P',variantId:null,ordered:'2',received:'0',receivedState:'VERIFIED_ZERO',unit:'each'}]},'/api/hc/v1/purchase-orders/PO',v=>{assert.equal(v.lines[0].received,'0');assert.equal(v.allocationEligible,false)}],
 ['poDeliveries',{id:'PO'},{poId:'PO',sourceRevision:'s1',observedAt:stamp,deliveries:[{deliveryId:'D',outletId:'O',lines:[{deliveryLineId:'DL',poLineId:'L',productId:'P',variantId:null,received:'1.25',receivedState:'VERIFIED_POSITIVE',unit:'each'}]}]},'/api/hc/v1/purchase-orders/PO/receipts',v=>{assert.equal(v.deliveries[0].lines[0].received,'1.25');assert.equal(v.allocationEligible,false)}]
];
for(const [operation,input,data,path,verify] of cases)test(operation,async()=>{const x=setup(ok(data));const r=await x.read(operation,input);assert.equal(r.status,200);assert.equal(r.body.coverage,'COMPLETE');assert.equal(x.seen[0].path,path);verify(r.body.value)});
for(const [name,response,status,code] of [
 ['typed Core expired session',error(401,'SESSION_REQUIRED'),401,'SESSION_REQUIRED'],
 ['typed Core denial',error(403,'FORBIDDEN'),403,'OPERATION_DENIED'],
 ['typed Core invalid request',error(400,'INVALID_REQUEST'),400,'INVALID_INPUT'],
 ['typed Core unavailability',error(503,'READ_UNAVAILABLE'),503,'SHARED_READ_UNAVAILABLE'],
 ['malformed error envelope',{status:403,body:{...base}},502,'SHARED_READ_INVALID_RESPONSE'],
 ['changed scope revision requires re-admission',ok([],{revision:'r2'}),401,'SESSION_REQUIRED'],
 ['invalid observation',ok([],{observedAt:'yesterday'}),502,'SHARED_READ_INVALID_RESPONSE'],
 ['duplicate identities',ok([{customerId:'001'},{customerId:'001'}]),502,'SHARED_READ_INVALID_RESPONSE'],
 ['transport exception',()=>{throw Error('fictional transport failure')},503,'SHARED_READ_UNAVAILABLE'],
])test(name,async()=>{const x=setup(response);const r=await x.read('customerSearch',{q:'Fixture'});assert.deepEqual(r,{status,body:{error:code}});assert.equal(x.seen.length,1)});
test('incomplete unknown credit remains null',async()=>{const x=setup(ok({customerId:'001',balanceStatus:'UNKNOWN',balance:null,sourceRevision:'s1',observedAt:stamp},{complete:false}));const r=await x.read('customerCredit',{id:'001'});assert.equal(r.status,200);assert.equal(r.body.coverage,'INCOMPLETE');assert.equal(r.body.value.balance,null)});
test('revocation after shared response refuses disclosure',async()=>{let n=0;const x=setup(ok([{customerId:'001'}]),async()=>++n===1);const r=await x.read('customerSearch',{q:'Fixture'});assert.deepEqual(r,{status:403,body:{error:'OPERATION_DENIED'}})});
test('mutations default disabled without transport',async()=>{const x=setup(ok([]));const r=await x.dispatch.dispatch({operation:'orderCreate',method:'POST',input:{}});assert.equal(r.status,423);assert.equal(x.seen.length,0)});
const productTarget={productId:'0002',variantId:'0003',name:'Kit',active:true};
test('typed identifier lookup preserves leading zeros and explicit kind',async()=>{const x=setup(ok({status:'EXACT_UNIQUE',complete:true,candidates:[productTarget]}));const r=await x.read('productLookup',{value:'000123',kind:'CUSTOM'});assert.equal(r.status,200);assert.deepEqual(x.seen[0].params,{value:'000123',kind:'CUSTOM'});assert.equal(x.seen[0].path,'/api/hc/v1/catalog/lookup');assert.equal(r.body.value.candidates[0].variantId,'0003');});
test('untyped lookup preserves ambiguity and incomplete evidence',async()=>{const v={status:'AMBIGUOUS',complete:false,candidates:[productTarget,{...productTarget,variantId:null}]};const x=setup(ok(v,{complete:false}));const r=await x.read('productLookup',{value:'000123'});assert.equal(r.status,200);assert.equal(r.body.coverage,'INCOMPLETE');assert.deepEqual(x.seen[0].params,{value:'000123'});assert.equal(r.body.value.status,'AMBIGUOUS');});
test('invalid typed lookup never invokes transport',async()=>{const x=setup(ok([]));assert.equal((await x.read('productLookup',{value:'001',kind:'BOGUS'})).status,400);assert.equal(x.seen.length,0);});
test('selection verifies exact product and nullable variant',async()=>{for(const variantId of [null,'0003']){const x=setup(ok({status:'EXACT_UNIQUE',complete:true,candidates:[{...productTarget,variantId}]}));const r=await x.read('productSelection',{productId:'0002',variantId});assert.equal(r.status,200);assert.equal(x.seen[0].path,'/api/hc/v1/catalog/selection');assert.deepEqual(x.seen[0].params,{productId:'0002',variantId:variantId??''});}});
test('mismatched or duplicate selection cannot be accepted',async()=>{for(const candidates of [[{...productTarget,productId:'WRONG'}],[productTarget,productTarget]]){const x=setup(ok({status:'EXACT_UNIQUE',complete:true,candidates}));assert.equal((await x.read('productSelection',{productId:'0002',variantId:'0003'})).status,502);}});

test('receiving unknown inventory is incomplete and never inferred as zero',async()=>{const x=setup(ok({productId:'P',variantId:null,outletId:'O',quantity:null,unit:null,asOf:null},{complete:false}));const r=await x.read('productInventory',{id:'P',variantId:null});assert.equal(r.status,200);assert.equal(r.body.coverage,'INCOMPLETE');assert.equal(r.body.value.quantity,null);});
test('receiving rejects future effective time and complete unknown inventory',async()=>{for(const data of [{productId:'P',variantId:null,outletId:'O',quantity:null,unit:null,asOf:null},{productId:'P',variantId:null,outletId:'O',quantity:'0',unit:'each',asOf:'2026-12-02T00:00:00.000Z'}]){const x=setup(ok(data));assert.equal((await x.read('productInventory',{id:'P',variantId:null})).status,502);}});
test('delivery unknown is explicit; no capacity and no duplicate delivery identity',async()=>{const line={deliveryLineId:'DL',poLineId:'L',productId:'P',variantId:null,received:null,receivedState:'UNKNOWN',unit:'each'},delivery={deliveryId:'D',outletId:'O',lines:[line]},data={poId:'PO',sourceRevision:'s1',observedAt:stamp,deliveries:[delivery]};const x=setup(ok(data));let r=await x.read('poDeliveries',{id:'PO'});assert.equal(r.status,200);assert.equal(r.body.value.deliveries[0].lines[0].received,null);assert.equal(r.body.value.allocationEligible,false);const y=setup(ok({...data,deliveries:[delivery,delivery]}));assert.equal((await y.read('poDeliveries',{id:'PO'})).status,502);});
test('invalid receiving targets do not call shared transport',async()=>{const x=setup(ok([]));for(const operation of ['poReceipt','poDeliveries','productInventory'])assert.equal((await x.read(operation,{id:'../wrong'})).status,400);assert.equal(x.seen.length,0);});

test('incomplete legacy VERIFIED credit never exposes a balance, including zero',async()=>{for(const amount of ['19.75','0.00']){const x=setup(ok({customerId:'001',balanceStatus:'VERIFIED',balance:{amount,currency:'USD'},sourceRevision:'s1',observedAt:stamp},{complete:false}));const r=await x.read('customerCredit',{id:'001'});assert.equal(r.status,200);assert.equal(r.body.coverage,'INCOMPLETE');assert.equal(r.body.value.balanceStatus,'UNKNOWN');assert.equal(r.body.value.balance,null);}});
test('explicit unavailable credit remains distinct and read-only',async()=>{const x=setup(ok({customerId:'001',balanceStatus:'UNAVAILABLE',balance:null,sourceRevision:'s1',observedAt:stamp},{complete:false}));const r=await x.read('customerCredit',{id:'001'});assert.equal(r.status,200);assert.equal(r.body.value.balanceStatus,'UNAVAILABLE');assert.equal(r.body.value.balance,null);assert.equal(x.seen[0].method,'GET');});

test('combined exact and supplier/manufacturer scope use existing Core lookup path',async()=>{const x=setup(ok({status:'EXACT_UNIQUE',complete:true,candidates:[productTarget]}));for(const input of [{value:'0001'},{value:'0001',kind:'SUPPLIER_SKU',supplierId:'0002'},{value:'0001',kind:'MANUFACTURER_PART',manufacturerId:'0003'}]){assert.equal((await x.read('productLookup',input)).status,200);assert.deepEqual(x.seen.at(-1).params,input);}assert.equal(x.seen.length,3);});
test('invalid relationships do not reach Core',async()=>{const x=setup(ok([]));for(const input of [{value:'1',supplierId:'S'},{value:'1',kind:'UPC',supplierId:'S'},{value:'1',kind:'SUPPLIER_SKU',supplierId:'../S'},{value:'1',kind:'SUPPLIER_SKU',manufacturerId:'M'}])assert.equal((await x.read('productLookup',input)).status,400);assert.equal(x.seen.length,0);});
test('ranked fields ordered and exact, legacy name-only unchanged',async()=>{const x=setup(ok({status:'CANDIDATES',complete:true,candidates:[productTarget]}));const matchFields=['name','description','supplierDescription','brand','manufacturer','identifier'];assert.equal((await x.read('productSearch',{q:'Fixture',matchFields})).status,200);assert.deepEqual(x.seen[0].params,{q:'Fixture',limit:20,matchFields:matchFields.join(',')});assert.equal((await x.read('productSearch',{q:'Fixture'})).status,200);assert.deepEqual(x.seen[1].params,{q:'Fixture',limit:20});for(const matchFields of [['description'],['name','name'],['name','bogus'],'name'])assert.equal((await x.read('productSearch',{q:'Fixture',matchFields})).status,400);assert.equal(x.seen.length,2);});
test('ranked response rejects duplicate or missing variant, exact lookup rejects ranked status',async()=>{for(const candidates of [[productTarget,productTarget],[{productId:'P',name:'Kit'}]]){const x=setup(ok({status:'CANDIDATES',complete:true,candidates}));assert.equal((await x.read('productSearch',{q:'Kit'})).status,502);}const x=setup(ok({status:'CANDIDATES',complete:true,candidates:[productTarget]}));assert.equal((await x.read('productLookup',{value:'Kit'})).status,502);});
test('product detail uses exact canonical identity and nullable variant',async()=>{for(const variantId of ['0003',null]){const x=setup(ok({...productTarget,variantId,sku:'0001'}));assert.equal((await x.read('productDetail',{productId:'0002',variantId})).status,200);assert.equal(x.seen[0].path,'/api/hc/v1/products/0002');assert.deepEqual(x.seen[0].params,{variantId:variantId??''});}const x=setup(ok({...productTarget,variantId:'OTHER'}));assert.equal((await x.read('productDetail',{productId:'0002',variantId:'0003'})).status,502);});
