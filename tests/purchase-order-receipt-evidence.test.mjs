import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileReceiptReview as reconcile} from '../services/lightspeed/purchaseOrderReceiptEvidence.js';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createPurchaseOrderReceiptEvidence} from '../services/lightspeed/purchaseOrderReceiptEvidence.js';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/purchase-order-receipt-evidence.json',import.meta.url),'utf8'));
const check=(name,mut,reason)=>test(name,()=>{const f=fixture();mut(f);const r=reconcile(f);assert.equal(r.status,'HOLD');assert.equal(r.reason,reason);assert.equal(r.allocationEligible,false)});
test('distinct lines and delivery evidence reconcile once, preserve exact IDs and immutable evidence',()=>{const f=fixture();const r=reconcile(f);assert.equal(r.status,'RECONCILED_REVIEW_ONLY');assert.equal(r.groups[0].received,'5');assert.equal(r.lines[0].productId,'0003');assert.equal(r.poId,'0001');assert.equal(r.lines[0].supplierSku,'00042');assert.equal(r.lines[0].deliveries[0].evidenceRef,'E-DL01');assert.equal(r.allocationEligible,false);assert.ok(Object.isFrozen(r.lines[0].deliveries));f.po.lines[0].received='99';assert.equal(r.lines[0].received,'2')});
test('fractional arithmetic exact across split deliveries',()=>{const f=fixture();f.po.lines[0].received='0.3';f.po.lines[1].received='0.00000001';const d=f.deliveries.deliveries[0];d.lines[0].received='0.1';d.lines[1].received='0.00000001';d.lines.push({...d.lines[0],deliveryLineId:'DL03',evidenceRef:'E-DL03',received:'0.2'});assert.equal(reconcile(f).groups[0].received,'0.30000001')});
test('large decimals beyond JS safe integer remain exact',()=>{const f=fixture();for(const l of f.po.lines){l.ordered='999999999999999999.99999999';l.received=l.ordered}for(const l of f.deliveries.deliveries[0].lines)l.received=f.po.lines[0].received;assert.equal(reconcile(f).groups[0].received,'1999999999999999999.99999998')});
test('explicit zero without a delivery is distinct from unknown',()=>{const f=fixture();f.po.lines[0].received='0.000';f.po.lines[0].receivedState='VERIFIED_ZERO';f.deliveries.deliveries[0].lines.shift();assert.equal(reconcile(f).lines[0].received,'0');assert.equal(reconcile(f).groups[0].received,'3')});
test('verified nonvariant identity remains explicit null',()=>{const f=fixture();for(const l of [...f.po.lines,...f.deliveries.deliveries[0].lines])l.variantId=null;assert.equal(reconcile(f).groups[0].variantId,null)});
for(const status of ['RECEIVED','CLOSED'])test('supported '+status+' status does not infer quantity',()=>{const f=fixture();f.po.status=status;assert.equal(reconcile(f).groups[0].received,'5')});
check('incomplete source',f=>f.deliveries.complete=false,'COVERAGE_INCOMPLETE');
check('unavailable source',f=>f.po.available=false,'SOURCE_UNAVAILABLE');
check('wrong account',f=>f.po.scope.providerAccount='OTHER','SOURCE_SCOPE_MISMATCH');
check('wrong supplier',f=>f.po.supplierId='OTHER','SOURCE_SCOPE_MISMATCH');
check('wrong PO',f=>f.deliveries.poId='OTHER','SOURCE_SCOPE_MISMATCH');
check('wrong outlet',f=>f.deliveries.deliveries[0].outletId='OTHER','DELIVERY_SCOPE_MISMATCH');
check('stale source revision',f=>f.deliveries.sourceRevision='R0','SOURCE_REVISION_OR_TIME');
check('stale observation',f=>f.po.observedAt='2026-12-01T19:00:00.000Z','SOURCE_REVISION_OR_TIME');
check('future observation',f=>f.po.observedAt='2026-12-01T22:00:00.000Z','SOURCE_REVISION_OR_TIME');
check('cancelled PO',f=>f.po.status='CANCELLED','PO_STATUS_HELD');
check('dispatched PO',f=>f.po.status='DISPATCHED','PO_STATUS_HELD');
check('missing evidence association',f=>delete f.po.lines[0].evidenceRef,'SOURCE_ASSOCIATION_AMBIGUOUS');
check('reused evidence association',f=>f.po.lines[0].evidenceRef='PO','SOURCE_ASSOCIATION_AMBIGUOUS');
check('duplicate PO line',f=>f.po.lines[1].lineId='L01','PO_LINE_DUPLICATE_OR_INVALID');
check('duplicate delivery header',f=>f.deliveries.deliveries.push({...f.deliveries.deliveries[0]}),'DELIVERY_DUPLICATE_OR_INVALID');
check('delivery-line ID reused across headers',f=>f.deliveries.deliveries.push({deliveryId:'D02',outletId:'O',evidenceRef:'D02-ref',lines:[{...f.deliveries.deliveries[0].lines[0],evidenceRef:'OTHER'}]}),'DELIVERY_LINE_DUPLICATE_OR_INVALID');
check('unverified variant',f=>f.po.lines[0].variantVerified=false,'LINE_IDENTITY_UNVERIFIED');
check('wrong variant',f=>f.deliveries.deliveries[0].lines[0].variantId='OTHER','DELIVERY_LINE_MISMATCH');
check('wrong product',f=>f.deliveries.deliveries[0].lines[0].productId='OTHER','DELIVERY_LINE_MISMATCH');
check('orphan delivery line',f=>f.deliveries.deliveries[0].lines[0].poLineId='OTHER','DELIVERY_LINE_MISMATCH');
check('unknown receipt',f=>Object.assign(f.po.lines[0],{received:null,receivedState:'UNKNOWN'}),'RECEIPT_UNKNOWN');
check('contradictory state',f=>f.po.lines[0].receivedState='VERIFIED_ZERO','QUANTITY_STATE_CONFLICT');
check('numeric coercion prohibited',f=>f.po.lines[0].received=2,'QUANTITY_INVALID');
check('boolean coercion prohibited',f=>f.po.lines[0].received=true,'QUANTITY_INVALID');
check('negative quantity',f=>f.po.lines[0].received='-1','QUANTITY_INVALID');
check('exponent quantity',f=>f.po.lines[0].received='2e0','QUANTITY_INVALID');
check('overreceipt',f=>f.po.lines[0].received='5','OVERRECEIPT');
check('delivery less than cumulative',f=>f.deliveries.deliveries[0].lines[0].received='1','PO_DELIVERY_TOTAL_CONFLICT');
check('delivery greater than cumulative',f=>f.deliveries.deliveries[0].lines[0].received='3','PO_DELIVERY_TOTAL_CONFLICT');
check('mixed units across compatible lines',f=>{f.po.lines[0].unit='CASE';f.deliveries.deliveries[0].lines[0].unit='CASE'},'MIXED_UNITS');
check('delivery unit differs',f=>f.deliveries.deliveries[0].lines[0].unit='CASE','DELIVERY_LINE_MISMATCH');
check('production scope disabled',f=>f.expected.scope.environment='production','EXPECTED_SCOPE_INVALID');

check('missing supplier SKU evidence',f=>delete f.po.lines[0].supplierSku,'SUPPLIER_SKU_INVALID');

const op='purchaseOrder.read', receiptOp='purchaseOrder.receipts';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function setup(operation=op,change=()=>{}){
 const f=fixture(),v=operation===op?f.po:f.deliveries;
 const authority={binding:'BOUND',scope:{tenant:'T',environment:'test',location:'O',sourceRef:'ACCOUNT-REF',revision:'SCOPE-R1'}};
 const raw=operation===op?{header:{id:'VENDOR-PO'},lines:v.lines.map(l=>({id:l.lineId}))}:{poId:'VENDOR-PO',deliveries:v.deliveries.map(d=>({raw:{id:d.deliveryId},lines:d.lines.map(l=>({id:l.deliveryLineId}))}))};
 const m={verified:true,operation,canonicalId:'0001',providerId:'VENDOR-PO',providerAccount:'A',supplierId:'0002',sourceRevision:'R1',evidenceRef:'MAP',scope:{...authority.scope},revision:authority.scope.revision};
 const o={verified:true,operation,canonicalId:'0001',providerId:'VENDOR-PO',rawDigest:hash(raw),binding:authority.binding,scope:{...authority.scope},mappingEvidenceRef:'MAP',observation:v};
 const state={m,o,raw,authority};change(state);
 const adapter=createPurchaseOrderReceiptEvidence({readMapping:async()=>m,readObservation:async()=>o,fingerprint:hash,clock:()=>Date.parse('2026-12-01T20:31:00.000Z'),maxObservationAgeMs:120000});
 return {adapter,map:()=>adapter.mappings[operation]({operation,canonicalId:'0001',authority}),admit:()=>adapter.admissions[operation]({operation,input:{id:'0001'},raw,authority}),state};
}
test('F08 named detail and receipt mapping/admission project public fields without internal proof',async()=>{
 for(const operation of [op,receiptOp]){const s=setup(operation);assert.equal((await s.map()).providerId,'VENDOR-PO');const r=await s.admit();assert.equal(r.verified,true);assert.equal(r.revision,'SCOPE-R1');assert.equal(r.data.sourceRevision,'R1');assert.equal(r.data.poId,'0001');assert.ok(Object.isFrozen(r.data));assert.ok(!JSON.stringify(r).includes('evidenceRef'));assert.ok(!JSON.stringify(r).includes('variantVerified'));assert.ok(!JSON.stringify(r).includes('VENDOR-PO'));assert.ok(!Object.hasOwn(r.data,'allocationEligible'));}
});
test('F08 independent complete coverage and unknown quantity remain distinct',async()=>{const s=setup(op,({o})=>{o.observation.complete=false;Object.assign(o.observation.lines[0],{received:null,receivedState:'UNKNOWN'})});const r=await s.admit();assert.equal(r.complete,false);assert.equal(r.data.lines[0].received,null);assert.equal(r.data.lines[0].receivedState,'UNKNOWN')});
const denial=(name,operation,mut,pattern)=>test(name,async()=>{await assert.rejects(setup(operation,mut).admit(),pattern)});
denial('F08 wrong authority scope mapping',op,({m})=>m.scope.location='OTHER',/MAPPING_UNAVAILABLE/);
denial('F08 raw provider target mismatch',op,({raw})=>raw.header.id='OTHER',/RAW_TARGET_MISMATCH/);
denial('F08 raw fingerprint mismatch',op,({o})=>o.rawDigest='OTHER',/OBSERVATION_UNAVAILABLE/);
denial('F08 observation actor binding mismatch',op,({o})=>o.binding='OTHER',/OBSERVATION_UNAVAILABLE/);
denial('F08 observation mapping evidence mismatch',op,({o})=>o.mappingEvidenceRef='OTHER',/OBSERVATION_UNAVAILABLE/);
denial('F08 stale observation',op,({o})=>o.observation.observedAt='2026-12-01T20:00:00.000Z',/OBSERVATION_SCOPE_OR_TIME/);
denial('F08 future observation',op,({o})=>o.observation.observedAt='2026-12-01T21:00:00.000Z',/OBSERVATION_SCOPE_OR_TIME/);
denial('F08 wrong provider account',op,({o})=>o.observation.scope.providerAccount='OTHER',/OBSERVATION_SCOPE_OR_TIME/);
denial('F08 source revision mismatch',op,({o})=>o.observation.sourceRevision='OTHER',/OBSERVATION_SCOPE_OR_TIME/);
denial('F08 omitted raw line cannot masquerade as complete',op,({o})=>o.observation.lines.pop(),/PO_COVERAGE_OR_STATUS/);
denial('F08 overreceipt held',op,({o})=>o.observation.lines[0].received='5',/OVERRECEIPT/);
denial('F08 supplier mismatch',op,({o})=>o.observation.supplierId='OTHER',/OBSERVATION_SCOPE_OR_TIME/);
denial('F08 delivery outlet mismatch',receiptOp,({o})=>o.observation.deliveries[0].outletId='OTHER',/DELIVERY_SCOPE_MISMATCH/);
denial('F08 omitted delivery line cannot masquerade as complete',receiptOp,({o})=>o.observation.deliveries[0].lines.pop(),/DELIVERY_COVERAGE/);
denial('F08 unverified variant',receiptOp,({o})=>o.observation.deliveries[0].lines[0].variantVerified=false,/LINE_IDENTITY_UNVERIFIED/);
test('F08 absent dependencies and operation substitution rejected',async()=>{assert.throws(()=>createPurchaseOrderReceiptEvidence(),/Trusted/);const s=setup();assert.throws(()=>s.adapter.admissions[op]({operation:receiptOp}),/OPERATION_MISMATCH/);assert.equal(s.adapter.admissions['purchaseOrder.list'],undefined)});

// F08 PO list source admission is optional, never grants whole-query visibility.
function listSetup(change=()=>{}){
 const operation='purchaseOrder.list',input={},authority={binding:'LIST-REQUEST',scope:{tenant:'T',environment:'test',location:'O',sourceRef:'ACCOUNT-REF',revision:'SCOPE-R1'}};
 const raw=[{id:'VENDOR-01',private:'canary'},{id:'VENDOR-02'}],observedAt='2026-12-01T20:30:00.000Z',scope={tenant:'T',environment:'test',providerAccount:'A',outletId:'O'};
 const o={verified:true,operation,input:{},binding:authority.binding,scope:{...authority.scope},rawDigest:hash(raw),observation:{available:true,complete:true,scope:{...scope},sourceRef:'ACCOUNT-REF',sourceRevision:'LIST-R1',observedAt,evidenceRef:'LIST-PROOF',rows:raw.map((r,i)=>({providerId:r.id,poId:'000'+(i+1),supplierId:'0002',outletId:'O',scope:{...scope},status:i?'CANCELLED':'OPEN',sourceRevision:'PO-R'+(i+1),observedAt,evidenceRef:'ROW-'+i,mappingVerified:true}))}};
 const state={raw,o,authority,input};change(state);
 const unused=()=>{throw Error('Unexpected detail mapping/observation')};
 const adapter=createPurchaseOrderReceiptEvidence({readMapping:unused,readObservation:unused,readListObservation:async()=>o,fingerprint:hash,clock:()=>Date.parse('2026-12-01T20:31:00.000Z'),maxObservationAgeMs:120000});
 return {adapter,invoke:()=>adapter.admissions[operation]({operation,input,raw,authority})};
}
test('F08 list admits exact mapped summaries, cancelled display only, no proof or quantity disclosure',async()=>{const s=listSetup(),r=await s.invoke();assert.equal(r.complete,true);assert.equal(r.data[0].poId,'0001');assert.equal(r.data[1].status,'CANCELLED');assert.equal(r.data[1].sourceRevision,'PO-R2');assert.deepEqual(Object.keys(r.data[0]).sort(),['observedAt','outletId','poId','sourceRevision','status','supplierId']);assert.doesNotMatch(JSON.stringify(r),/VENDOR|canary|LIST-PROOF|allocationEligible/);assert.equal(s.adapter.mappings['purchaseOrder.list'],undefined);assert.ok(Object.isFrozen(r.data[0]))});
test('F08 independently complete empty list differs from incomplete empty list',async()=>{for(const complete of [true,false]){const r=await listSetup(({raw,o})=>{raw.length=0;o.rawDigest=hash(raw);o.observation.rows=[];o.observation.complete=complete}).invoke();assert.equal(r.complete,complete);assert.deepEqual(r.data,[])}});
test('F08 incomplete list preserves explicit coverage',async()=>assert.equal((await listSetup(({o})=>o.observation.complete=false).invoke()).complete,false));
const listDeny=(name,mut,reason)=>test('F08 list '+name,async()=>assert.rejects(listSetup(mut).invoke(),reason));
listDeny('unexpected filters',({input})=>input.outletId='O',/INVALID_LIST_TARGET/);
listDeny('wrong digest',({o})=>o.rawDigest='OTHER',/LIST_OBSERVATION_UNAVAILABLE/);
listDeny('wrong binding',({o})=>o.binding='OTHER',/LIST_OBSERVATION_UNAVAILABLE/);
listDeny('wrong source reference',({o})=>o.observation.sourceRef='OTHER',/LIST_SCOPE_OR_TIME/);
listDeny('unavailable observation',({o})=>o.observation.available=false,/LIST_SCOPE_OR_TIME/);
listDeny('stale collection',({o})=>o.observation.observedAt='2026-12-01T20:00:00.000Z',/LIST_SCOPE_OR_TIME/);
listDeny('duplicate raw ID',({raw})=>raw[1].id=raw[0].id,/LIST_RAW_IDENTITY_INVALID/);
listDeny('omitted provider row',({o})=>o.observation.rows.pop(),/LIST_COVERAGE_OR_IDENTITY/);
listDeny('duplicate canonical PO',({o})=>o.observation.rows[1].poId='0001',/LIST_COVERAGE_OR_IDENTITY/);
listDeny('wrong outlet cannot be filtered silently',({o})=>o.observation.rows[1].outletId='OTHER',/LIST_ROW_SCOPE_OR_TIME/);
listDeny('wrong provider account',({o})=>o.observation.rows[1].scope.providerAccount='OTHER',/LIST_ROW_SCOPE_OR_TIME/);
listDeny('unverified row mapping',({o})=>o.observation.rows[1].mappingVerified=false,/LIST_ROW_SCOPE_OR_TIME/);
listDeny('future row',({o})=>o.observation.rows[1].observedAt='2026-12-01T20:30:30.000Z',/LIST_ROW_SCOPE_OR_TIME/);
listDeny('unreviewed status',({o})=>o.observation.rows[1].status='DISPATCHED',/LIST_ROW_SCOPE_OR_TIME/);
listDeny('duplicate evidence reference',({o})=>o.observation.rows[1].evidenceRef='ROW-0',/SOURCE_ASSOCIATION_AMBIGUOUS/);

// January 1.0 bridge regression: use the same canonical digest as Core.
import {createPurchaseOrderReceiptEvidenceForRequest} from '../services/lightspeed/purchaseOrderReceiptEvidence.js';
import {fingerprintLightspeedPayload as coreHash} from '../services/lightspeed/idempotency.js';
const bridgeOps=['purchaseOrder.read','purchaseOrder.receipts','purchaseOrder.list'];
function bridgeFixture(operation=bridgeOps[0],options={}){
 const f=fixture(),list=operation===bridgeOps[2],detail=operation===bridgeOps[0],input=list?{}:{id:'0001'},scope={tenant:'T',environment:'test',location:'O',sourceRef:'ACCOUNT-REF',revision:'SCOPE-R1'},authority={binding:options.binding??'REQ-1',scope},providerInput=list?{}:{id:'VENDOR-PO'};
 const raw=list?[{id:'VENDOR-PO'}]:detail?{header:{id:'VENDOR-PO'},lines:f.po.lines.map(l=>({id:l.lineId}))}:{poId:'VENDOR-PO',deliveries:f.deliveries.deliveries.map(d=>({raw:{id:d.deliveryId},lines:d.lines.map(l=>({id:l.deliveryLineId}))}))};
 const source=list?{available:true,complete:true,scope:f.po.scope,sourceRef:scope.sourceRef,sourceRevision:'LIST-R1',observedAt:f.po.observedAt,evidenceRef:'LIST',rows:[{providerId:'VENDOR-PO',poId:'0001',supplierId:'0002',outletId:'O',scope:f.po.scope,status:'OPEN',sourceRevision:'R1',observedAt:f.po.observedAt,evidenceRef:'ROW',mappingVerified:true}]}:detail?f.po:f.deliveries;
 const mapping={verified:true,operation,canonicalId:'0001',providerId:'VENDOR-PO',providerAccount:'A',supplierId:'0002',sourceRevision:'R1',evidenceRef:'MAP',scope,revision:scope.revision};
 const independent={verified:true,operation,...(list?{input:{}}:{canonicalId:'0001',providerId:'VENDOR-PO',mappingEvidenceRef:'MAP'}),binding:authority.binding,scope,rawDigest:coreHash(raw),observation:source};
 const state={now:Date.parse('2026-12-01T20:31:00.000Z'),mapping,independent,projectionCalls:0,observationCalls:0,allowed:true};
 const path='/api/2026-04/purchase_orders',receipt={operation,input,providerInput,scope,binding:authority.binding,rawDigest:coreHash(raw),retrievedAt:new Date(state.now).toISOString(),attemptedPathDigests:[coreHash(path)]};
 let actual=options.createReceipt?.({clock:()=>state.now});
 const read=options.readReceipt??(actual?actual.read:async q=>q.operation===receipt.operation&&coreHash(q.input)===coreHash(receipt.input)&&coreHash(q.scope)===coreHash(receipt.scope)&&q.rawDigest===receipt.rawDigest?structuredClone(receipt):null);
 const readProof=async q=>{state.observationCalls++;assert.equal(q.retrieval.rawDigest,independent.rawDigest);return structuredClone(state.independent)};
 const bridge=createPurchaseOrderReceiptEvidenceForRequest({authorizeProjection:async q=>{state.projectionCalls++;assert.equal(q.authority.binding,authority.binding);assert.equal(q.verified,true);return state.allowed},readRetrievalReceipt:read,readMapping:async()=>structuredClone(state.mapping),readObservation:readProof,...(options.listDisabled?{}:{readListObservation:readProof}),fingerprint:coreHash,clock:()=>state.now,maxObservationAgeMs:120000});
 const map=()=>bridge.mappings[operation]({operation,canonicalId:'0001',authority});
 const capture=()=>{if(actual)assert.equal(actual.capture({operation,input,providerInput,authority,raw,attemptedPaths:[path]}),true);};
 const admit=()=>bridge.admissions[operation]({operation,input,raw,authority});
 const begin=async()=>{if(!list)await map();capture();return admit()};
 const confirm=(v,patch={})=>bridge.confirmDisclosure({operation,input,authority,projection:{revision:v.revision,complete:v.complete,observedAt:v.observedAt,data:v.data},...patch});
 return {state,bridge,receipt,actual,map,capture,admit,begin,confirm,authority,raw};
}
for(const operation of bridgeOps)test('January request bridge: '+operation+' exact retrieval and independent proof; one projection decision',async()=>{const s=bridgeFixture(operation),v=await s.begin();assert.equal(v.verified,true);assert.equal(s.state.projectionCalls,1);assert.equal(await s.confirm(v),true);assert.equal(s.state.observationCalls,2);assert.equal(s.state.projectionCalls,1);assert.equal(await s.confirm(v),false);assert.doesNotMatch(JSON.stringify(v),/VENDOR-PO|evidenceRef|retrievedAt/)});
test('January request bridge: list opt-in and missing retrieval fail closed',async()=>{const s=bridgeFixture(bridgeOps[2],{listDisabled:true});assert.equal(s.bridge.admissions[bridgeOps[2]],undefined);const t=bridgeFixture(bridgeOps[0],{readReceipt:()=>null});await assert.rejects(t.begin(),/RETRIEVAL_UNAVAILABLE/);assert.equal(t.state.observationCalls,0)});
test('January request bridge: exact original mapping cannot change during retrieval',async()=>{const s=bridgeFixture();await s.map();s.state.mapping.evidenceRef='CHANGED';await assert.rejects(s.admit(),/MAPPING_CHANGED/);assert.equal(s.state.projectionCalls,0)});
test('January request bridge: wrong binding or provider target cannot admit',async()=>{for(const patch of [{binding:'OTHER'},{providerInput:{id:'OTHER'}},{retrievedAt:'2026-12-01T20:00:00.000Z'},{attemptedPathDigests:[]}]){let s; s=bridgeFixture(bridgeOps[0],{readReceipt:()=>({...s.receipt,...patch})});await assert.rejects(s.begin(),/RETRIEVAL_UNAVAILABLE/);assert.equal(s.state.observationCalls,0)}});
test('January request bridge: independent proof is mandatory, no retrieval-only admission',async()=>{const s=bridgeFixture();s.state.independent.verified=false;await assert.rejects(s.begin(),/INDEPENDENT_OBSERVATION_REQUIRED/);assert.equal(s.state.projectionCalls,0)});
test('January request bridge: exact projection denial cannot disclose',async()=>{const s=bridgeFixture();s.state.allowed=false;await assert.rejects(s.begin(),/PROJECTION_DENIED/);assert.equal(s.state.projectionCalls,1);assert.equal(await s.bridge.confirmDisclosure({}),false)});
test('January request bridge: final withdrawal, mapping change, expiry or projection tampering denied',async()=>{for(const change of [s=>s.state.independent.observation.evidenceRef='REPLACED',s=>s.state.mapping.evidenceRef='REPLACED',s=>s.state.now+=121000,s=>s.state.independent.verified=false]){const s=bridgeFixture(),v=await s.begin();change(s);assert.equal(await s.confirm(v),false);assert.equal(s.state.projectionCalls,1)}const s=bridgeFixture(),v=await s.begin();assert.equal(await s.confirm(v,{projection:{...v,data:{poId:'OTHER'}}}),false)});
test('January request bridge: concurrent same target isolated; request reuse fails closed',async()=>{const a=bridgeFixture(bridgeOps[0],{binding:'A'}),b=bridgeFixture(bridgeOps[0],{binding:'B'});const [av,bv]=await Promise.all([a.begin(),b.begin()]);assert.equal(await a.confirm(av,{authority:b.authority}),false);assert.equal(await b.confirm(bv),true);const s=bridgeFixture();await s.map();await assert.rejects(s.map(),/REQUEST_REUSE/);await assert.rejects(s.admit(),/REQUEST_REUSE/)});
test('January request bridge: native reciprocal exact Core retrieval helper for all three operations',{skip:!process.env.HC_PURCHASING_CORE_RECEIPT_MODULE},async()=>{const {createAlphaReadReceipt}=await import(process.env.HC_PURCHASING_CORE_RECEIPT_MODULE);for(const operation of bridgeOps){const s=bridgeFixture(operation,{createReceipt:createAlphaReadReceipt}),v=await s.begin();assert.equal(await s.confirm(v),true);s.actual.close();assert.equal(s.actual.read({operation,input:operation===bridgeOps[2]?{}:{id:'0001'},scope:s.authority.scope,rawDigest:coreHash(s.raw)}),null)}const a=bridgeFixture(bridgeOps[0],{createReceipt:createAlphaReadReceipt,binding:'A'}),b=bridgeFixture(bridgeOps[0],{createReceipt:createAlphaReadReceipt,binding:'B'});const [av,bv]=await Promise.all([a.begin(),b.begin()]);a.actual.close();assert.equal(await a.confirm(av),false);assert.equal(await b.confirm(bv),true)});
