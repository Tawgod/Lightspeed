import {createAlphaReadReceipt} from '../services/lightspeed/alphaReadReceipt.js';
// Core-owned isolated reciprocal tests, not a replacement Security evaluator.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createAlphaSharedReadHandler,createAlphaReadSources} from '../routes/alphaSharedReads.js';
import {createAlphaDomainDispatch,createAlphaProtectedReadHandler} from '../services/lightspeed/alphaReadComposition.js';
import {fingerprintLightspeedPayload as fingerprint} from '../services/lightspeed/idempotency.js';
import {createJanuaryOrderEvidence,createJanuaryOrderEvidenceForRequest} from '../.customer-source/services/lightspeed/januaryOrderEvidence.js';
import {createJanuaryOrderObservation} from '../.customer-source/services/lightspeed/januaryOrderObservation.js';
import {createPurchaseOrderReceiptEvidence,createPurchaseOrderReceiptEvidenceForRequest} from '../.purchasing-source/services/lightspeed/purchaseOrderReceiptEvidence.js';
const scope={tenant:'T',environment:'test',location:'O',sourceRef:'ACCOUNT-REF',revision:'SCOPE-R1'},authority={binding:'fixture-request',scope};
const f=JSON.parse(readFileSync(new URL('../.purchasing-source/tests/fixtures/purchase-order-receipt-evidence.json',import.meta.url),'utf8'));
const customerRow={id:'REMOTE-C',name:'Fictional Customer',private:'canary'};
const customerRaw={data:customerRow},poHeader={id:'VENDOR-PO'},poLines=f.po.lines.map(l=>({id:l.lineId}));
const deliveries=f.deliveries.deliveries.map(d=>({raw:{id:d.deliveryId},lines:d.lines.map(l=>({id:l.deliveryLineId}))}));
const poRaw={header:poHeader,lines:poLines},receiptRaw={poId:'VENDOR-PO',deliveries};
const clock=()=>Date.parse('2026-12-01T20:31:00.000Z');
function fixture({missingReceipt=false,unknown=false,denyBefore=false,denyDisclose=false,wrongProof=false}={}){
 const paths=[],checks=[],observedAt=f.po.observedAt;
 const observation=createJanuaryOrderObservation({fingerprint,clock,maxAgeMs:120000,readReceipt:async q=>{
  // Independently specified fictional receipt; not generated from incoming raw digest.
  if(missingReceipt||q.operation!=='customer.read')return null;
  return {verified:true,operation:'customer.read',input:{id:'C'},scope,rawDigest:fingerprint(customerRaw),sourceRevision:'CUSTOMER-R1',observedAt,complete:true};
 },resolveCanonical:async q=>q.type==='customer'&&q.providerId==='REMOTE-C'?{verified:true,type:'customer',providerId:'REMOTE-C',canonicalId:'C',scope}:null,readSaleLines:async()=>null});
 const customer=createJanuaryOrderEvidence({fingerprint,readObservation:observation,readMapping:async q=>q.canonicalId==='C'?{verified:true,scope,canonicalId:'C',providerId:'REMOTE-C'}:null,authorizeProjection:async q=>q.operation==='customer.read'&&q.input.id==='C'&&q.projection.data.customerId==='C'});
 const purchase=createPurchaseOrderReceiptEvidence({fingerprint,clock,maxObservationAgeMs:120000,readMapping:async q=>q.canonicalId==='0001'?{verified:true,operation:q.operation,canonicalId:'0001',providerId:'VENDOR-PO',providerAccount:'A',supplierId:'0002',sourceRevision:'R1',evidenceRef:'MAP',scope,revision:scope.revision}:null,readObservation:async q=>{
  const detail=q.operation==='purchaseOrder.read',v=structuredClone(detail?f.po:f.deliveries);
  if(unknown&&detail){v.complete=false;Object.assign(v.lines[0],{received:null,receivedState:'UNKNOWN'})}
  return {verified:true,operation:q.operation,canonicalId:'0001',providerId:'VENDOR-PO',rawDigest:fingerprint(detail?poRaw:receiptRaw),binding:wrongProof?'wrong':authority.binding,scope,mappingEvidenceRef:'MAP',observation:v};
 }});
 const dispatch=createAlphaDomainDispatch({admissions:{...customer.admissions,...purchase.admissions},mappings:{...customer.mappings,...purchase.mappings}});
 const sources=createAlphaReadSources({domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');const path=url.split('.app')[1];paths.push(path);let data;
  if(path==='/api/2.0/customers/REMOTE-C')data=customerRow;
  else if(path==='/api/2026-04/purchase_orders/VENDOR-PO')data=poHeader;
  else if(path.includes('/purchase_orders/VENDOR-PO/line_items'))data=poLines;
  else if(path.includes('/deliveries/D01/line_items'))data=deliveries[0].lines;
  else if(path.includes('/deliveries?'))data=deliveries.map(d=>d.raw);
  else throw Error('Unexpected fixture path');
  return new Response(JSON.stringify({data}),{status:200});
 }});
 const handler=createAlphaSharedReadHandler({authorize:async(_r,q)=>{checks.push(q);return (denyBefore&&q.phase==='before'||denyDisclose&&q.phase==='disclose')?null:authority},admit:dispatch.admitDomain,createSources:sources,getLookup:async()=>null,mapTarget:dispatch.mapDomainTarget,assertAvailable:dispatch.assertAvailable});
 async function invoke(path){let status,body;await handler({method:'GET',url:'/api/hc/v1'+path},{writeHead(s){status=s},end(x){body=JSON.parse(x)}});return {status,body}}
 return {handler,invoke,paths,checks};
}
test('F07 actual Customer observation and admission through native Core transport and HTTP',async()=>{
 const s=fixture(),server=createServer(s.handler);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 try{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/hc/v1/customers/C'),b=await r.json();assert.equal(r.status,200);assert.deepEqual(b.data,{customerId:'C',name:'Fictional Customer'});assert.doesNotMatch(JSON.stringify(b),/canary|REMOTE-C|fixture-request/);assert.deepEqual(s.paths,['/api/2.0/customers/REMOTE-C']);assert.equal(s.checks.at(-1).phase,'disclose')}
 finally{await new Promise(resolve=>server.close(resolve))}
});
test('F08 actual Purchasing named maps and admissions use Core PO and delivery reads',async()=>{
 const s=fixture(),po=await s.invoke('/purchase-orders/0001'),r=await s.invoke('/purchase-orders/0001/receipts');assert.equal(po.status,200);assert.equal(r.status,200);assert.equal(po.body.data.lines[0].variantId,'0004');assert.equal(po.body.data.lines[0].received,'2');assert.equal(r.body.data.deliveries[0].lines[0].poLineId,'L01');assert.doesNotMatch(JSON.stringify([po.body,r.body]),/evidenceRef|VENDOR-PO|allocationEligible/);assert.equal(s.paths.length,4);
});
test('F07/F08 missing independent evidence, mismatched proof and final denial cannot disclose',async()=>{
 const a=fixture({missingReceipt:true});assert.equal((await a.invoke('/customers/C')).status,503);
 const b=fixture({wrongProof:true});assert.equal((await b.invoke('/purchase-orders/0001')).status,503);
 const c=fixture({denyBefore:true});assert.equal((await c.invoke('/customers/C')).status,403);assert.deepEqual(c.paths,[]);
 const d=fixture({denyDisclose:true});const r=await d.invoke('/purchase-orders/0001');assert.equal(r.status,403);assert.equal(r.body.data,undefined);
 const e=fixture({unknown:true});const po=await e.invoke('/purchase-orders/0001');assert.equal(po.status,200);assert.equal(po.body.complete,false);assert.equal(po.body.data.lines[0].received,null);assert.equal((await e.invoke('/purchase-orders')).status,503);
});

test('F07/F08 retrieval-only receipt bound to canonical input, provider target, request and parsed data',async()=>{
 const r=createAlphaReadReceipt({clock}),paths=[];
 const s=createAlphaSharedReadHandler({authorize:async()=>authority,mapTarget:async()=>({verified:true,canonicalId:'C',providerId:'REMOTE-C',revision:scope.revision}),getLookup:async()=>null,createSources:createAlphaReadSources({domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{paths.push(url.split('.app')[1]);assert.equal(opts.method,'GET');return new Response(JSON.stringify(customerRaw),{status:200})}}),captureRetrieval:r.capture,admit:async q=>{
   const lookup={operation:'customer.read',input:{id:'C'},scope,rawDigest:fingerprint(customerRaw)};
   const observed=r.read(lookup);assert.equal(observed.binding,authority.binding);assert.deepEqual(observed.providerInput,{id:'REMOTE-C'});assert.deepEqual(observed.attemptedPathDigests,[fingerprint('/api/2.0/customers/REMOTE-C')]);assert.equal(observed.retrievedAt,new Date(clock()).toISOString());assert.equal(observed.verified,undefined);assert.equal(observed.complete,undefined);assert.equal(observed.sourceRevision,undefined);assert.equal(observed.raw,undefined);
   assert.equal(r.read({...lookup,input:{id:'wrong'}}),null);assert.equal(r.read({...lookup,rawDigest:'wrong'}),null);assert.equal(r.read({...lookup,scope:{...scope,location:'wrong'}}),null);
   // Retrieval is necessary but insufficient. No independent source admission.
   return null;
 }});
 let status,body;await s({method:'GET',url:'/api/hc/v1/customers/C'},{writeHead(s){status=s},end(x){body=JSON.parse(x)}});assert.equal(status,503);assert.equal(body.data,undefined);assert.equal(paths.length,1);r.close();assert.equal(r.read({operation:'customer.read',input:{id:'C'},scope,rawDigest:fingerprint(customerRaw)}),null);
});

test('F07/F08 latest request-local owner factories use captured retrieval and independent receipt; missing proof cannot disclose',async()=>{
 const listRaw=[{id:'VENDOR-01',private:'canary'},{id:'VENDOR-02'}],observedAt=new Date().toISOString(),providerScope={tenant:'T',environment:'test',providerAccount:'A',outletId:'O'};
 const independent={customer:{rawDigest:fingerprint(customerRaw),sourceRevision:'CUSTOMER-R1',observedAt:f.po.observedAt,complete:true},list:{rawDigest:fingerprint(listRaw),observation:{available:true,complete:true,scope:providerScope,sourceRef:scope.sourceRef,sourceRevision:'LIST-R1',observedAt,evidenceRef:'LIST-PROOF',rows:listRaw.map((r,i)=>({providerId:r.id,poId:'000'+(i+1),supplierId:'0002',outletId:'O',scope:providerScope,status:i?'CANCELLED':'OPEN',sourceRevision:'PO-R'+(i+1),observedAt,evidenceRef:'ROW-'+i,mappingVerified:true}))}}};
 let number=0,deny=false,missing=false,withdraw=false,withdrawn=false,closed=0,guardCalls=0;const readers=[],paths=[],projectionCalls=[];
 const security={bindRequest(req){const a={binding:'fixture-'+(++number),scope};let projected=null;return {authorize:async(r,q)=>{if(r!==req||deny&&q.phase==='disclose')return null;if(q.phase==='disclose'&&!projected)return null;if(q.phase==='disclose'&&withdraw)withdrawn=true;return a},authorizeProjection:async q=>{projectionCalls.push(q);projected=q;return q.authority.binding===a.binding&&q.verified===true&&(q.operation==='customer.read'?q.data.customerId==='C':q.operation==='purchaseOrder.list'?q.data.every(p=>p.outletId==='O'):q.data.poId==='0001')},getFailure:()=>deny?'DENIED':null}}};
 const requestDomains={createAdapters({authorizeProjection,readRetrievalReceipt}){
  readers.push(readRetrievalReceipt);
  const observation=createJanuaryOrderObservation({fingerprint,clock,maxAgeMs:120000,readReceipt:async q=>{
    if(missing)return null;const expected=independent.customer;
    const receipt=readRetrievalReceipt({operation:q.operation,input:q.input,scope:q.scope,rawDigest:expected.rawDigest});
    if(!receipt||receipt.providerInput.id!=='REMOTE-C')return null;
    return {verified:true,operation:'customer.read',input:{id:'C'},scope,...expected};
  },resolveCanonical:async q=>q.type==='customer'&&q.providerId==='REMOTE-C'?{verified:true,type:'customer',providerId:'REMOTE-C',canonicalId:'C',scope}:null,readSaleLines:async()=>null});
  const customer=createJanuaryOrderEvidenceForRequest({requestAuthority:{authorizeProjection},fingerprint,readObservation:observation,readMapping:async q=>q.canonicalId==='C'?{verified:true,scope,canonicalId:'C',providerId:'REMOTE-C'}:null});
  const purchase=createPurchaseOrderReceiptEvidenceForRequest({authorizeProjection,readRetrievalReceipt,fingerprint,clock:Date.now,maxObservationAgeMs:120000,readMapping:async q=>q.canonicalId==='0001'?{verified:true,operation:q.operation,canonicalId:'0001',providerId:'VENDOR-PO',providerAccount:'A',supplierId:'0002',sourceRevision:'R1',evidenceRef:'MAP',scope,revision:scope.revision}:null,readObservation:async q=>{
    if(missing||withdrawn)return null;
    const detail=q.operation==='purchaseOrder.read',v=structuredClone(detail?f.po:f.deliveries);
    v.observedAt=observedAt;
    const rawDigest=fingerprint(detail?poRaw:receiptRaw);
    return {verified:true,operation:q.operation,canonicalId:'0001',providerId:'VENDOR-PO',rawDigest,binding:q.authority.binding,scope,mappingEvidenceRef:'MAP',observation:v};
  },readListObservation:async q=>{
    if(missing||withdrawn)return null;const expected=independent.list;
    return {verified:true,operation:q.operation,input:{},binding:q.authority.binding,scope,...expected};
  }});
  return {admissions:{...customer.admissions,...purchase.admissions},mappings:{...customer.mappings,...purchase.mappings},confirmDisclosure:async q=>{if(q.operation.startsWith('purchaseOrder.')){guardCalls++;return purchase.confirmDisclosure(q)}return q.operation==='customer.read'},close:()=>{closed++;purchase.close()}};
 }};
 const handler=createAlphaProtectedReadHandler({enabled:true,authority:security,readSessionToken:()=>null,requestDomains,composition:{createCatalogAlphaLookup:()=>({getLookup:async()=>null,admit:async()=>null}),createCatalogAlphaTargetMapping:()=>async()=>null,readCurrent:async()=>null,readMapping:async()=>null,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection:()=>async()=>null,readObservation:async()=>null},provider:{domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');const p=url.split('.app')[1];paths.push(p);if(p==='/api/2.0/customers/REMOTE-C')return new Response(JSON.stringify(customerRaw));if(p==='/api/2026-04/purchase_orders/VENDOR-PO')return new Response(JSON.stringify({data:poHeader}));if(p.includes('/purchase_orders/VENDOR-PO/line_items'))return new Response(JSON.stringify({data:poLines}));if(p.includes('/deliveries/D01/line_items'))return new Response(JSON.stringify({data:deliveries[0].lines}));if(p.includes('/deliveries?'))return new Response(JSON.stringify({data:deliveries.map(d=>d.raw)}));if(p.includes('/purchase_orders'))return new Response(JSON.stringify({data:listRaw}));throw Error('Unexpected path')}}}});
 const server=createServer(handler);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 try{
  const base='http://127.0.0.1:'+server.address().port+'/api/hc/v1';
  let r=await fetch(base+'/customers/C');assert.equal(r.status,200);assert.equal((await r.json()).data.customerId,'C');assert.equal(projectionCalls.length,1);
  r=await fetch(base+'/purchase-orders');assert.equal(r.status,200);const list=await r.json();assert.deepEqual(list.data.map(x=>x.poId),['0001','0002']);assert.doesNotMatch(JSON.stringify(list),/VENDOR|canary|LIST-PROOF/);
  r=await fetch(base+'/purchase-orders/0001');assert.equal(r.status,200);assert.equal((await r.json()).data.lines[0].received,'2');
  r=await fetch(base+'/purchase-orders/0001/receipts');assert.equal(r.status,200);assert.equal((await r.json()).data.deliveries[0].lines[0].poLineId,'L01');
  assert.equal(guardCalls,3);
  withdraw=true;r=await fetch(base+'/purchase-orders/0001');assert.equal(r.status,503);assert.equal((await r.json()).data,undefined);assert.equal(guardCalls,4);withdraw=false;withdrawn=false;
  missing=true;r=await fetch(base+'/customers/C');assert.equal(r.status,503);r=await fetch(base+'/purchase-orders');assert.equal(r.status,503);
  missing=false;deny=true;r=await fetch(base+'/purchase-orders');assert.equal(r.status,403);
  assert.equal(closed,number);assert.ok(readers.every(read=>read({operation:'customer.read',input:{id:'C'},scope,rawDigest:independent.customer.rawDigest})===null));
 }finally{await new Promise(resolve=>server.close(resolve))}
});

test('C5 legacy customer name phone email search via owner receipt and admission',async()=>{
 const raw=[{id:'REMOTE-C',name:'Fictional Customer',email:'fixture@example.invalid',phone:'555-010-0000'}],queries=['Fictional Customer','555-010-0000','fixture@example.invalid'];
 const paths=['/api/2026-04/search?type=customers&page_size=20&first_name=Fictional&last_name=Customer','/api/2026-04/search?type=customers&page_size=20&phone=555-010-0000','/api/2026-04/search?type=customers&page_size=20&email=fixture%40example.invalid'];
 for(let i=0;i<queries.length;i++){
  const input={q:queries[i],limit:20},receipt=createAlphaReadReceipt({clock}),expected={verified:true,operation:'customer.search',scope,input,rawDigest:fingerprint(raw),sourceRevision:'CUSTOMER-R1',observedAt:f.po.observedAt,complete:true};let count=0,admitted=false;
  const owner=createJanuaryOrderEvidenceForRequest({requestAuthority:{authorizeProjection:async q=>{admitted=q.operation==='customer.search'&&q.data[0].customerId==='C';return admitted}},fingerprint,readObservation:createJanuaryOrderObservation({fingerprint,clock,maxAgeMs:120000,readReceipt:async q=>{const r=receipt.read({operation:q.operation,input:q.input,scope:q.scope,rawDigest:expected.rawDigest});return r?.attemptedPathDigests[0]===fingerprint(paths[i])?expected:null},resolveCanonical:async q=>q.type==='customer'&&q.providerId==='REMOTE-C'?{verified:true,type:'customer',providerId:'REMOTE-C',canonicalId:'C',scope}:null,readSaleLines:async()=>null}),readMapping:async q=>q.canonicalId==='C'?{verified:true,scope,canonicalId:'C',providerId:'REMOTE-C'}:null});
  const handler=createAlphaSharedReadHandler({authorize:async(_r,q)=>q.phase==='disclose'&&!admitted?null:authority,admit:owner.admissions['customer.search'],getLookup:async()=>null,mapTarget:async()=>null,captureRetrieval:receipt.capture,createSources:createAlphaReadSources({domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{count++;assert.equal(opts.method,'GET');assert.equal(url.split('.app')[1],paths[i]);return new Response(JSON.stringify({data:raw}))}})});
  let status,body;await handler({method:'GET',url:'/api/hc/v1/customers/search?q='+encodeURIComponent(input.q)},{writeHead(s){status=s},end(x){body=JSON.parse(x)}});assert.equal(status,200);assert.deepEqual(body.data,[{customerId:'C',name:'Fictional Customer'}]);assert.equal(count,1);receipt.close();
 }
});
