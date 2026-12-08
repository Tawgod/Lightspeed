// Manual reciprocal test: exact Core/Security PR158 at .core-source.
// Actual M10/M8 engine; fictional SQL, authorization decisions and ledger.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalDomainAdapterM10} from '../.core-source/services/lightspeed/domainAdapterM10.js';
import {prepareExecutionM7} from '../.core-source/services/lightspeed/localTransactionM7.js';
import {fingerprintLightspeedPayload as fingerprint} from '../.core-source/services/lightspeed/idempotency.js';
import {createOrderEntryAggregateAdapter,orderEntryEffectFields} from '../orders-entry-c6-aggregate.mjs';
import {prepareOrderEntry} from '../orders-entry-plan.mjs';
import {createOrderEntryPgEffects} from '../orders-entry-pg-effects.mjs';
const actor={type:'employee',realm:'employee',id:'17',tenant:'fixture',delegation:{kind:'none'}};
const now=1000000,location='store',executionScope='test.orders.entry',effectOperation='order.create',requestId='request-0001';
async function setup({denyStage,historyFailure=false,commitUnknown=false,mutatePrepared=false,withholdReadback=false}={}){
 const draft={customerId:'c1',notes:'Pickup',items:[{productId:'p1',variantId:null,quantity:2,notes:'one',orderKind:'SPECIAL_ORDER'},{productId:'p2',variantId:'v2',quantity:1,notes:'two',orderKind:'INDIVIDUAL_PREORDER'}]};
 const plan=await prepareOrderEntry({draft,requestId,actor:actor.id,revision:'policy1',resolveEvidence:async()=>({verified:true,revision:'policy1',customer:{customerId:'c1',localId:'7',providerId:'c-remote'},items:[{productId:'p1',variantId:null,localId:'11',providerId:'p-remote-1',active:true,name:'First',sku:'0007',upc:null},{productId:'p2',variantId:'v2',localId:'12',providerId:'p-remote-2',active:true,name:'Second',sku:'0008',upc:null}]})});
 const target={type:'special-order-entry',id:requestId};
 const effect=(operation,fields)=>({operation,target,location,fields:[...fields]});
 const execution=prepareExecutionM7({tenant:actor.tenant,scope:executionScope,key:requestId,actor,targets:[target],effects:[effect(effectOperation,orderEntryEffectFields)],expectedRevisions:[{target,revision:null}],payload:{before:null,after:plan}});
 const approval={reference:'approval-1',executionDigest:fingerprint(execution),reviewerId:actor.id,expiresAt:now+60000};
 const prepared={execution,approval,readEffects:[effect('order.read',['id','revision'])],reconcileEffects:[effect('order.inspect',['id','revision'])]};
 let durable={header:null,items:[],history:[],claim:null,audit:[],receipt:null},attempts=0,denials=0;
 const queryFor=state=>async(sql,p)=>{
  if(sql.startsWith('SELECT id FROM special_order_items WHERE import_key=$1'))return {rows:state.items.filter(x=>x.import_key===p[0]).map(x=>({id:x.item_id}))};
  if(sql.startsWith('SELECT id::text AS id,lightspeed_customer_id'))return {rows:[{id:'7',lightspeed_customer_id:'c-remote'}]};
  if(sql.startsWith('SELECT id::text AS id,lightspeed_product_id'))return {rows:[{id:p[0],lightspeed_product_id:p[0]==='11'?'p-remote-1':'p-remote-2',is_active:true}]};
  if(sql.startsWith('SELECT id FROM special_order_items WHERE import_key=ANY'))return {rows:state.items.filter(x=>p[0].includes(x.import_key)).slice(0,1)};
  if(sql.startsWith('INSERT INTO special_orders(')){attempts++;state.header={order_id:'51',customer_id:p[0],source:'dashboard',order_notes:p[1],created_by:p[2]};return {rows:[{id:'51'}]}}
  if(sql.startsWith('INSERT INTO special_order_items(')){const x={item_id:String(state.items.length+61),product_id:p[1],requested_name:p[2],requested_sku:p[3],requested_upc:p[4],quantity:p[5],status:p[6],item_notes:p[7],import_key:p[8]};state.items.push(x);return {rows:[{id:x.item_id}]}};
  if(sql.startsWith('INSERT INTO order_status_history(')){if(historyFailure)throw Error('fixture history failure');state.history.push(p);return {rowCount:1}};
  if(sql.startsWith('SELECT o.id::text AS order_id'))return {rows:state.items.filter(x=>p[0].includes(x.import_key)).map(x=>({...state.header,...x,initial_history:state.history.filter(h=>h[0]===x.item_id&&h[1]===x.status&&h[2]===state.header.created_by).length,item_count:state.items.length}))};
  throw Error('Unexpected SQL');
 };
 const rich=effects=>effects.flatMap(e=>e.fields.map(field=>({operation:e.operation,resourceType:e.target.type,resourceId:e.target.id,location:e.location,field,tenant:actor.tenant,environment:'test',relationships:[]})));
 const options={security:{VERSION:'HC-AUTHZ/0.1.0',executionScopeDigest:q=>fingerprint([q.version,q.actor,q.evidenceRef,q.executionDigest,q.executionEffects,q.approvalId]),validateOfflineAllow:(_q,r)=>r.allowed===true},clock:()=>now,readPolicyVersion:async()=> 'policy1',decide:async q=>({allowed:q.stage!==denyStage,issuedAt:now-5,expiresAt:now+1000}),deriveScope:async({command,reads,inspects})=>({evidenceRef:'fixture-evidence',executionEffects:rich(command.effects),readEffects:rich(reads),inspectEffects:rich(inspects)})};
 const transaction=async work=>{
  const s=structuredClone(durable),tx={query:queryFor(s),claim:async meta=>{if(s.claim){return s.claim.fingerprint===meta.fingerprint&&s.receipt?{state:'replay',result:s.receipt}:{state:'conflict'}}s.claim=meta;return {state:'claimed'}},appendAudit:async a=>s.audit.push(a),complete:async({result})=>{s.receipt=result}};
  const r=await work(tx);durable=s;
  if(commitUnknown&&attempts===1)throw Object.assign(Error('fixture commit acknowledgement lost'),{code:'CORE_COMMIT_UNKNOWN'});
  return r;
 };
 const ports={authorizationOptions:options,resolveActor:async()=>actor,resolvePrepared:async()=>{const b=structuredClone(prepared);if(mutatePrepared)b.execution.payload.after.actor='999';return b},admitPrepared:async()=>true,verifyLocked:async()=>true,transaction,auditDenied:async()=>{denials++},inspectCommitted:async meta=>durable.claim?.fingerprint===meta.fingerprint&&durable.receipt?{state:'committed',fingerprint:meta.fingerprint,result:durable.receipt}:null,inspectOrder:async({plan:p})=>withholdReadback?null:createOrderEntryPgEffects({query:queryFor(durable)}).inspect(p)};
 const a=createOrderEntryAggregateAdapter({tenant:actor.tenant,location,executionScope,effectOperation,createLocalDomainAdapterM10,fingerprint,ports});
 return {run:()=>a.run({context:{fixture:true},request:{requestId}}),state:()=>structuredClone(durable),attempts:()=>attempts,denials:()=>denials};
}
test('actual shared M10/M8 create and replay: one header, two items, one audit/receipt',async()=>{
 const f=await setup(),r=await f.run();assert.equal(r.state,'verified');assert.deepEqual(r.result,{id:'51',revision:1});assert.equal(f.state().items.length,2);assert.equal(f.state().history.length,2);assert.equal(f.state().audit.length,1);const replay=await f.run();assert.equal(replay.state,'verified');assert.equal(f.attempts(),1);assert.equal(f.state().audit.length,1);
});
test('precommit denial and history error leave no header, lines, claim or audit',async()=>{
 for(const cfg of [{denyStage:'precommit'},{historyFailure:true}]){const f=await setup(cfg);assert.notEqual((await f.run()).state,'verified');const s=f.state();assert.equal(s.header,null);assert.equal(s.items.length,0);assert.equal(s.claim,null);assert.equal(s.audit.length,0)}
});
test('lost commit acknowledgment uses original shared receipt, no repeat insert',async()=>{
 const f=await setup({commitUnknown:true});assert.equal((await f.run()).state,'verified');assert.equal(f.attempts(),1);assert.equal(f.state().audit.length,1);
});
test('tampered prepared actor denied before effect; withheld disclosure never returns committed ID',async()=>{
 const a=await setup({mutatePrepared:true});assert.equal((await a.run()).state,'undisclosed');assert.equal(a.attempts(),0);
 const f=await setup({withholdReadback:true});const r=await f.run();assert.equal(r.state,'undisclosed');assert.equal(Object.hasOwn(r,'result'),false);assert.equal(f.attempts(),1);assert.equal(f.state().audit.length,1);
});
