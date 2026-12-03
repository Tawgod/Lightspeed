import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublicScannerLookup} from '../extension/product-scanner/scanner-public-lookup.mjs';
const a={productId:'p1',variantId:null,name:'Model',active:true},b={productId:'p1',variantId:'blue',name:'Blue',active:true};
const envelope=(status,candidates,revision='r1',complete=true)=>({version:'hc.alpha.read/1',readOnly:true,revision,complete,observedAt:'2026-12-01T00:00:00.000Z',data:{status,complete,candidates}});
test('literal typed lookup and explicit nullable selection',async()=>{
 const calls=[];const lookup=createPublicScannerLookup({request:async(op,q)=>{calls.push([op,q]);return envelope(op==='catalog.lookup'?'EXACT_UNIQUE':'VERIFIED_SELECTION',[a])}});
 assert.equal((await lookup.search('000123',{kind:'CUSTOM'})).status,'SELECTED');
 assert.deepEqual(calls,[['catalog.lookup',{value:'000123',kind:'CUSTOM'}],['catalog.selection',{productId:'p1',variantId:''}]]);
});
test('name candidates always require manual choice',async()=>{
 const calls=[];const lookup=createPublicScannerLookup({request:async(op,q)=>{calls.push([op,q]);return op==='catalog.name'?envelope('CANDIDATES',[b]):envelope('VERIFIED_SELECTION',[b])}});
 const s=await lookup.search('Blue',{mode:'name'});assert.equal(s.status,'AMBIGUOUS');assert.equal(calls.length,1);assert.equal(await lookup.select(a),null);assert.equal((await lookup.select(b)).selected.variantId,'blue');assert.deepEqual(calls[1],['catalog.selection',{productId:'p1',variantId:'blue'}]);
});
test('withheld active, incomplete, denial and unavailable distinct',async()=>{
 const run=async(response)=>createPublicScannerLookup({request:async()=>response}).search('0001');
 assert.equal((await run(envelope('EXACT_UNIQUE',[{productId:'p1',variantId:null,name:'Model'}]))).status,'ACTIVE_UNKNOWN');
 assert.equal((await run(envelope('EXACT_UNIQUE',[{...a,active:false}]))).status,'INACTIVE');
 assert.equal((await run(envelope('NO_MATCH',[],'r1',false))).status,'INCOMPLETE');
 assert.equal((await run(envelope('NO_MATCH',[]))).status,'NO_MATCH');
 assert.equal((await run({version:'hc.alpha.read/1',readOnly:true,error:{code:'FORBIDDEN'}})).status,'DENIED');
 assert.equal((await run({version:'hc.alpha.read/1',readOnly:true,error:{code:'READ_UNAVAILABLE'}})).status,'UNAVAILABLE');
 assert.equal((await run(envelope('AMBIGUOUS',[a,a]))).status,'UNAVAILABLE');
});
test('selection revision and target must match',async()=>{
 for(const selected of [envelope('VERIFIED_SELECTION',[b]),envelope('VERIFIED_SELECTION',[a],'r2')]){
 const lookup=createPublicScannerLookup({request:async op=>op==='catalog.lookup'?envelope('EXACT_UNIQUE',[a]):selected});assert.equal((await lookup.search('0001')).status,'INCOMPLETE');
 }
});
test('stale response ignored and invalid input not sent',async()=>{
 let release,calls=0;const lookup=createPublicScannerLookup({request:async(op,q)=>{calls++;return q.value==='slow'?new Promise(r=>release=r):envelope('NO_MATCH',[])}});
 const pending=lookup.search('slow');assert.equal((await lookup.search('new')).status,'NO_MATCH');release(envelope('EXACT_UNIQUE',[a]));assert.equal(await pending,null);
 assert.equal((await lookup.search('x',{supplierId:'supplier'})).status,'INVALID');assert.equal(calls,2);
});

test('on-demand detail preserves permitted values and exact identity',async()=>{
 const calls=[];const lookup=createPublicScannerLookup({request:async(op,q)=>{calls.push([op,q]);return op==='product.read'?{...envelope('VERIFIED_SELECTION',[a]),data:{productId:'p1',variantId:null,sku:'0001',retail:{amount:'12.50',currency:'USD',basis:'EXCLUDING_TAX'},identifiers:[{kind:'CUSTOM',value:'0001'}],secret:'not projected'}}:envelope(op==='catalog.lookup'?'EXACT_UNIQUE':'VERIFIED_SELECTION',[a])}});
 assert.equal((await lookup.details()).status,'NOT_SELECTED');assert.equal(calls.length,0);
 await lookup.search('0001');assert.equal(calls.length,2);
 const d=await lookup.details();assert.equal(d.status,'DETAIL');assert.equal(d.fields.sku,'0001');assert.equal(d.fields.retail.amount,'12.50');assert.equal(d.fields.wholesale,undefined);assert.equal(d.fields.secret,undefined);assert.deepEqual(calls[2],['product.read',{productId:'p1',variantId:''}]);
});
test('detail denies wrong target, stale revision and forbidden response',async()=>{
 for(const response of [{...envelope('VERIFIED_SELECTION',[a]),data:{productId:'p1',variantId:'blue'}},{...envelope('VERIFIED_SELECTION',[a],'r2'),data:a},{version:'hc.alpha.read/1',readOnly:true,error:{code:'FORBIDDEN'}}]){
 const lookup=createPublicScannerLookup({request:async op=>op==='product.read'?response:envelope(op==='catalog.lookup'?'EXACT_UNIQUE':'VERIFIED_SELECTION',[a])});
 await lookup.search('0001');assert.equal((await lookup.details()).status,response.error?'DENIED':'INCOMPLETE');
 }
});
test('detail response after reset ignored',async()=>{
 let release;const lookup=createPublicScannerLookup({request:async op=>op==='product.read'?new Promise(r=>release=r):envelope(op==='catalog.lookup'?'EXACT_UNIQUE':'VERIFIED_SELECTION',[a])});
 await lookup.search('0001');const pending=lookup.details();lookup.reset();release({...envelope('VERIFIED_SELECTION',[a]),data:a});assert.equal(await pending,null);
});
test('authorized partial detail displays only projected fields, never complete or writable',async()=>{
 const response={...envelope('VERIFIED_SELECTION',[a],'r1',false),data:{productId:'p1',variantId:null,name:'Model',retail:{amount:'0.00',currency:'USD',basis:'EXCLUDING_TAX'},wholesale:null,secret:'not projected'}};
 const lookup=createPublicScannerLookup({request:async op=>op==='product.read'?response:envelope(op==='catalog.lookup'?'EXACT_UNIQUE':'VERIFIED_SELECTION',[a])});
 await lookup.search('0001');const d=await lookup.details();assert.equal(d.status,'DETAIL_PARTIAL');assert.deepEqual(d.fields,{name:'Model',retail:{amount:'0.00',currency:'USD',basis:'EXCLUDING_TAX'}});assert.equal(d.complete,undefined);assert.equal(d.writeAllowed,undefined);
});
test('partial detail still rejects stale, wrong target, malformed observation and denied responses',async()=>{
 const good={...envelope('VERIFIED_SELECTION',[a],'r1',false),data:{productId:'p1',variantId:null,name:'Model'}};
 for(const [response,status] of [[{...good,revision:'r2'},'INCOMPLETE'],[{...good,data:{...good.data,variantId:'blue'}},'INCOMPLETE'],[{...good,observedAt:'invalid'},'UNAVAILABLE'],[{...good,error:{code:'FORBIDDEN'}},'DENIED'],[{...good,data:{productId:'p1',variantId:null,wholesale:null}},'INCOMPLETE']]){
  const lookup=createPublicScannerLookup({request:async op=>op==='product.read'?response:envelope(op==='catalog.lookup'?'EXACT_UNIQUE':'VERIFIED_SELECTION',[a])});await lookup.search('0001');assert.deepEqual(await lookup.details(),{status});
 }
});
test('ranked search is explicit and never falls back after denial',async()=>{
 const calls=[];const lookup=createPublicScannerLookup({request:async(op,q)=>{calls.push([op,q]);return {version:'hc.alpha.read/1',readOnly:true,error:{code:'FORBIDDEN'}}}});
 assert.equal((await lookup.search('Model',{mode:'name',matchFields:['name','description','identifier']})).status,'DENIED');
 assert.deepEqual(calls,[['catalog.name',{q:'Model',limit:100,matchFields:'name,description,identifier'}]]);
 for(const fields of [['description'],['name','name'],['name','secret']])assert.equal((await lookup.search('x',{mode:'name',matchFields:fields})).status,'INVALID');assert.equal(calls.length,1);
});
