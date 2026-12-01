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
 ['productInventory',{id:'P',variantId:null},{productId:'P',variantId:null,quantity:'0',outletId:'O'},'/api/hc/v1/inventory/products/P',v=>assert.equal(v.quantity,'0')],
 ['supplierList',{},[{id:'S',name:'Supplier'}],'/api/hc/v1/suppliers',v=>assert.equal(v[0].id,'S')],
 ['poReceipt',{id:'PO'},{poId:'PO',lines:[{lineId:'L',received:'0',receivedState:'VERIFIED_ZERO'}]},'/api/hc/v1/purchase-orders/PO',v=>{assert.equal(v.lines[0].received,'0');assert.equal(v.allocationEligible,false)}]
];
for(const [operation,input,data,path,verify] of cases)test(operation,async()=>{const x=setup(ok(data));const r=await x.read(operation,input);assert.equal(r.status,200);assert.equal(r.body.coverage,'COMPLETE');assert.equal(x.seen[0].path,path);verify(r.body.value)});
for(const [name,response,status,code] of [
 ['typed Core denial',error(403,'FORBIDDEN'),403,'OPERATION_DENIED'],
 ['typed Core invalid request',error(400,'INVALID_REQUEST'),400,'INVALID_INPUT'],
 ['typed Core unavailability',error(503,'READ_UNAVAILABLE'),503,'SHARED_READ_UNAVAILABLE'],
 ['malformed error envelope',{status:403,body:{...base}},502,'SHARED_READ_INVALID_RESPONSE'],
 ['invalid scope revision',ok([],{revision:'r2'}),502,'SHARED_READ_INVALID_RESPONSE'],
 ['invalid observation',ok([],{observedAt:'yesterday'}),502,'SHARED_READ_INVALID_RESPONSE'],
 ['duplicate identities',ok([{customerId:'001'},{customerId:'001'}]),502,'SHARED_READ_INVALID_RESPONSE'],
 ['transport exception',()=>{throw Error('fictional transport failure')},503,'SHARED_READ_UNAVAILABLE'],
])test(name,async()=>{const x=setup(response);const r=await x.read('customerSearch',{q:'Fixture'});assert.deepEqual(r,{status,body:{error:code}});assert.equal(x.seen.length,1)});
test('incomplete unknown credit remains null',async()=>{const x=setup(ok({customerId:'001',balanceStatus:'UNKNOWN',balance:null,sourceRevision:'s1',observedAt:stamp},{complete:false}));const r=await x.read('customerCredit',{id:'001'});assert.equal(r.status,200);assert.equal(r.body.coverage,'INCOMPLETE');assert.equal(r.body.value.balance,null)});
test('revocation after shared response refuses disclosure',async()=>{let n=0;const x=setup(ok([{customerId:'001'}]),async()=>++n===1);const r=await x.read('customerSearch',{q:'Fixture'});assert.deepEqual(r,{status:403,body:{error:'OPERATION_DENIED'}})});
test('mutations default disabled without transport',async()=>{const x=setup(ok([]));const r=await x.dispatch.dispatch({operation:'orderCreate',method:'POST',input:{}});assert.equal(r.status,423);assert.equal(x.seen.length,0)});
