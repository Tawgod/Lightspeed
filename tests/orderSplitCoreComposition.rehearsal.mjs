// Explicit opt-in native fictional rehearsal. Not part of routine test discovery.
// Run from disposable Split checkout with sibling .core-source and .catalog-source
// checkouts inside that workspace at the exact pinned revisions below.
// No live URL, credentials, provider calls, listener beyond loopback, or mutations.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createSplitSharedReadConsumer} from '../routes/orderSplit.js';
const root=new URL('../',import.meta.url);
for(const [dir,sha] of [
 ['.core-source/','7db3a4ab8e6026aef2136acc559e04d68c29ca20'],
 ['.catalog-source/','90f539de4def20c9b5f3b05cbb8b2c774d137afa']
]){
 const cwd=fileURLToPath(new URL(dir,root));
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim(),sha);
 assert.equal(execFileSync('git',['status','--porcelain','--untracked-files=no'],{cwd,encoding:'utf8'}).trim(),'');
}
const {createAlphaReadComposition}=await import('../.core-source/services/lightspeed/alphaReadComposition.js');
const {createCatalogAlphaLookup}=await import('../.catalog-source/services/lightspeed/catalogAlphaLookup.js');
const {createCatalogAlphaTargetMapping}=await import('../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js');
const observedAt='2026-12-01T12:00:00.000Z';
const source={sourceRevision:'fixture-source-1',observedAt};
const customers=[{customerId:'c1',name:'Alex Example'},{customerId:'c2',name:'Alex Example'}];
const sales=[{saleId:'0012',customerId:'c1',invoiceNumber:'00042',status:'pending'},{saleId:'0013',customerId:'c1',status:'closed'}];
const detail={...sales[0],...source,lines:[{lineId:'0001',productId:'p1',variantId:null,quantity:'3',unit:'each'}]};
const fulfillment={fulfillmentId:'f1',saleId:'0012',status:'COMPLETE',pickedUpQuantity:'1',unit:'each',...source};
async function setup(t,{missing,denyPhase,revisionChange=false,incomplete=false,unavailableCredit=false,wrongCustomer=false,missingMapping=false}={}){
 const paths=[];let requests=0,revision='r1';
 const admissions={};
 const fixture={
  'customer.search':customers,
  'customer.read':customers[0],
  'sale.search':wrongCustomer?[{...sales[0],customerId:'c2'}]:sales,
  'sale.read':detail,
  'fulfillment.read':[fulfillment],
  'customer.credit':{customerId:'c1',...source,balanceStatus:unavailableCredit?'UNAVAILABLE':'VERIFIED',balance:unavailableCredit?null:{amount:'0.00',currency:'USD',basis:'balance'}}
 };
 // Raw canaries are operation-specific; these adapters are fictional only.
 for(const [op,data] of Object.entries(fixture))if(op!==missing)admissions[op]=async({raw,authority})=>{
   const rows=Array.isArray(raw)?raw:[raw?.data??raw];
   const observed=rows.length>0&&rows.every(row=>(row.raw??row)?.fixtureOperation===op);
   return {verified:observed,revision:authority.scope.revision,complete:!(op==='customer.search'&&incomplete)&&!(op==='customer.credit'&&unavailableCredit),observedAt,data};
 };
 const mappings=Object.fromEntries(['customer.read','customer.credit','sale.search.customer','sale.read','fulfillment.read'].filter(op=>!missingMapping||op!=='sale.search.customer').map(op=>[op,async({canonicalId,authority})=>({verified:true,canonicalId,providerId:'vendor-'+canonicalId,revision:authority.scope.revision})]));
 const handler=createAlphaReadComposition({
   authorize:async(_req,q)=>q.phase===denyPhase?null:{binding:'fixture',scope:{tenant:'fictional',environment:'test',location:'outlet',sourceRef:'fixture',revision}},
   createCatalogAlphaLookup,createCatalogAlphaTargetMapping,
   readCurrent:async()=>{throw Error('Unexpected Catalog read')},authorizeProjection:async()=>false,readMapping:async()=>{throw Error('Unexpected Catalog mapping')},
   domainAdapters:{admissions,mappings},
   provider:{domain:'fictional',token:'fixture',fetchImpl:async(rawUrl,opts)=>{
     const u=new URL(rawUrl);assert.equal(u.origin,'https://fictional.retail.lightspeed.app');assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);paths.push(u.pathname+u.search);
     let op,collection=false;
     if(u.pathname==='/api/2026-04/search'&&u.searchParams.get('type')==='customers'){op='customer.search';collection=true}
     else if(u.pathname==='/api/2.0/customers/vendor-c1')op='customer.read';
     else if(u.pathname==='/api/2026-04/search'&&u.searchParams.get('type')==='sales'&&u.searchParams.get('customer_id')==='vendor-c1'){op='sale.search';collection=true}
     else if(u.pathname==='/api/2.0/sales/vendor-0012')op='sale.read';
     else if(u.pathname==='/api/2.0/fulfillments'&&u.searchParams.get('sale_id')==='vendor-0012'){op='fulfillment.read';collection=true}
     else if(u.pathname==='/api/2026-07/store_credits/vendor-c1')op='customer.credit';
     else throw Error('Unexpected provider path '+u.pathname);
     const raw={id:'fixture-'+op,fixtureOperation:op};
     return new Response(JSON.stringify({data:collection?[raw]:raw}),{status:200});
   }}
 });
 const server=createServer((req,res)=>{if(revisionChange&&++requests===2)revision='r2';else if(!revisionChange)requests++;void handler(req,res)});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))});
 const base='http://127.0.0.1:'+server.address().port;
 const consumer=createSplitSharedReadConsumer({get:async path=>{const r=await fetch(base+path,{redirect:'error'});return {status:r.status,body:await r.json()}}});
 return {consumer,paths,requests:()=>requests};
}
test('same-name customer search preserves identity and incomplete coverage',async t=>{const {consumer}=await setup(t,{incomplete:true});const r=await consumer.searchCustomers('Alex Example');assert.deepEqual(r.customers.map(x=>x.customerId),['c1','c2']);assert.equal(r.complete,false);assert.equal(r.requiresSelection,true);assert.equal(r.executionEnabled,false)});
test('exact customer order lookup preserves invoice and excludes terminal candidate',async t=>{const {consumer}=await setup(t);const r=await consumer.customerOrders('c1');assert.equal(r.orders.length,1);assert.equal(r.orders[0].saleId,'0012');assert.equal(r.orders[0].invoiceNumber,'00042');assert.equal(r.orders[0].eligibility,'unverified');assert.equal(r.executionEnabled,false)});
test('aggregate pickup cannot establish outstanding line quantities',async t=>{const {consumer}=await setup(t);const r=await consumer.orderDetail('c1','0012','r1');assert.equal(r.lines[0].lineId,'0001');assert.equal(r.lines[0].quantity,'3');assert.equal(r.lines[0].fulfilled,null);assert.equal(r.lines[0].outstanding,null);assert.equal(r.executionEnabled,false)});
test('verified zero and unavailable credit differ',async t=>{const a=await setup(t),b=await setup(t,{unavailableCredit:true});const zero=await a.consumer.customerCredit('c1','r1'),unknown=await b.consumer.customerCredit('c1','r1');assert.equal(zero.amount,'0.00');assert.equal(zero.status,'VERIFIED');assert.equal(unknown.amount,null);assert.equal(unknown.status,'UNAVAILABLE')});
test('scope revision change across reads fails closed',async t=>{const {consumer}=await setup(t,{revisionChange:true});await assert.rejects(consumer.customerOrders('c1'),{code:'REVISION_CHANGED'})});
test('initial denial does not reach provider',async t=>{const {consumer,paths}=await setup(t,{denyPhase:'before'});await assert.rejects(consumer.searchCustomers('Alex'),{code:'FORBIDDEN'});assert.deepEqual(paths,[])});
test('disclosure revocation prevents result',async t=>{const {consumer,paths}=await setup(t,{denyPhase:'disclose'});await assert.rejects(consumer.searchCustomers('Alex'),{code:'FORBIDDEN'});assert.equal(paths.length,1)});
test('missing registered admission never reaches provider or falls back',async t=>{const {consumer,paths,requests}=await setup(t,{missing:'customer.search'});await assert.rejects(consumer.searchCustomers('Alex'),{code:'READ_UNAVAILABLE'});assert.deepEqual(paths,[]);assert.equal(requests(),1)});
test('missing sale customer mapping stops filtered provider request',async t=>{const {consumer,paths}=await setup(t,{missingMapping:true});await assert.rejects(consumer.customerOrders('c1'),{code:'READ_UNAVAILABLE'});assert.deepEqual(paths,['/api/2.0/customers/vendor-c1'])});
test('wrong customer projection rejected by Core before disclosure',async t=>{const {consumer}=await setup(t,{wrongCustomer:true});await assert.rejects(consumer.customerOrders('c1'),{code:'READ_UNAVAILABLE'})});
