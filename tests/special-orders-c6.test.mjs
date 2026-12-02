import test from 'node:test';
import assert from 'node:assert/strict';
import {createSpecialOrderC6} from '../special-orders-c6.mjs';
const fingerprint=v=>JSON.stringify(v);
const record={source:'hc-january-test',customerId:'0001',lineId:'0002',productId:'0003',variantId:null,quantity:1,notes:'test',status:'OOS'};
const target={type:'special-order',id:'0004'};
const allFields=['source','customerid','lineid','productid','variantid','quantity','notes','status'];
function setup({op='orderCreate',before=null,after=record,revision=null,effectFields=allFields,lockedRow=before===null?null:{revision,record:before},enableWrites=true,admit=true,verify=true,inspect=null,patch={}}={}){
 const calls=[];
 let stored=lockedRow;
 const command={version:'core.execution.v7',environment:'test',tenant:'test-tenant',scope:'test.orders',key:'test-key-0001',targets:[target],effects:[{operation:'special-order.test-effect',target,location:'test-outlet',fields:effectFields}],expectedRevisions:[{target,revision}],payload:{before,after},...patch};
 const adapter={executionScope:'test.orders',effectOperation:'special-order.test-effect',authorizationOptions:{},resolveActor:()=>{},resolvePrepared:async()=>({execution:command}),admitPrepared:async()=>{calls.push('admit');return admit},verifyLocked:async()=>{calls.push('verify');return verify},transaction:()=>{},auditDenied:()=>{},inspectCommitted:()=>{},inspectRecord:async()=>{calls.push('readback');return inspect===null?stored:inspect}};
 // Deliberately a scripted M10 interface, not a persistence or authorization test.
 const createLocalDomainAdapterM10=cfg=>({async run({context,request}){
  calls.push('prepare');let b;try{b=await cfg.resolvePrepared({context,request})}catch{return {state:'undisclosed',retryAllowed:false}};
  const evidence=[{target,row:lockedRow}];
  if(!await cfg.verifyExecution({command:b.execution,evidence}))return {state:'revision_conflict',retryAllowed:false};
  try{const receipt=await cfg.apply({insertDomain:async x=>{calls.push('insert');stored={revision:1,record:x.record};return 1},replaceDomain:async x=>{calls.push('replace');assert.equal(x.expectedRevision,revision);stored={revision:revision+1,record:x.record};return revision+1}},b.execution,evidence);return {state:'verified',retryAllowed:false,result:await cfg.projectResult(receipt,{command:b.execution})}}catch{return {state:'unknown',retryAllowed:false}}
 }});
 const engine=createSpecialOrderC6({environment:'test',enableWrites,tenant:'test-tenant',location:'test-outlet',createLocalDomainAdapterM10,fingerprint,adapters:{[op]:adapter}});
 return {calls,run:(request={key:command.key})=>engine.run(op,{context:{},request}),stored:()=>stored};
}
test('create exact marked test order through typed insert and independent projection',async()=>{const x=setup();assert.deepEqual(await x.run(),{state:'verified',retryAllowed:false,result:{id:'0004',revision:1}});assert.deepEqual(x.calls,['prepare','admit','verify','insert','readback']);assert.deepEqual(x.stored().record,record)});
test('edit quantity and notes only against expected original revision',async()=>{const after={...record,quantity:2,notes:'updated'};const x=setup({op:'orderEdit',before:record,after,revision:1,effectFields:['notes','quantity']});assert.equal((await x.run()).state,'verified');assert.equal(x.stored().revision,2);assert.deepEqual(x.stored().record,after)});
test('cancel retains identity and quantity, records terminal status',async()=>{const x=setup({op:'orderCancel',before:record,after:{...record,status:'CANCELLED'},revision:2,effectFields:['status']});assert.equal((await x.run()).state,'verified');assert.equal(x.stored().record.status,'CANCELLED');assert.equal(x.stored().record.productId,'0003')});
test('default refusal and invalid request shape do not invoke writer',async()=>{for(const [x,request] of [[setup({enableWrites:false}),{key:'test-key-0001'}],[setup(),{key:'test-key-0001',customerId:'injected'}]]){assert.equal((await x.run(request)).state,'undisclosed');assert.deepEqual(x.calls,[])}});
test('invalid record, variant, identity, lifecycle, effect field or location denied',async()=>{for(const x of [setup({after:{...record,source:'dashboard'}}),setup({after:{...record,variantId:'0005'}}),setup({after:{...record,quantity:0}}),setup({op:'orderEdit',before:record,after:{...record,customerId:'0009'},revision:1,effectFields:['customerid']}),setup({op:'orderEdit',before:{...record,status:'CANCELLED'},after:record,revision:2,effectFields:['status']}),setup({op:'orderCancel',before:record,after:{...record,status:'CANCELLED',quantity:2},revision:1,effectFields:['status','quantity']}),setup({effectFields:['status']}),setup({patch:{effects:[{operation:'special-order.test-effect',target,location:'other',fields:allFields}]}})]){assert.equal((await x.run()).state,'undisclosed');assert.equal(x.calls.includes('insert')||x.calls.includes('replace'),false)}});
test('missing current admission, related-row lock proof or changed revision blocks apply',async()=>{for(const x of [setup({admit:false}),setup({verify:false}),setup({op:'orderEdit',before:record,after:{...record,quantity:2},revision:1,effectFields:['quantity'],lockedRow:{revision:2,record}}),setup({lockedRow:{revision:1,record}})]){assert.notEqual((await x.run()).state,'verified');assert.equal(x.calls.includes('insert')||x.calls.includes('replace'),false)}});
test('independent readback mismatch is unknown and never retries',async()=>{const x=setup({inspect:{revision:1,record:{...record,quantity:9}}});assert.deepEqual(await x.run(),{state:'unknown',retryAllowed:false});assert.equal(x.calls.filter(c=>c==='insert').length,1);assert.equal(x.calls.filter(c=>c==='readback').length,1)});
