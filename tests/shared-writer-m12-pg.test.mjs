import test from 'node:test';
import assert from 'node:assert/strict';
import * as security from '../.journal-security-source/tests/fixtures/hc-secure-s25h-contract.mjs';
import {deriveCatalogIntentM12} from '../services/lightspeed/productCatalogAdapterM12.js';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';
import {withRemoteM7Pg} from './fixtures/coreRemoteM7Pg.mjs';
const now=2000000;
const live={active:true,revoked:false,startsAt:0,expiresAt:now+100000};
const tenant='catalog-fixture',actor={id:'91001',realm:'employee',tenant};
const target=(productId='P1',variantId=null)=>({productId,variantId});
const ev={source:'fixture',provenance:'normalized-row'};
const same=(a,b)=>a.productId===b.productId&&a.variantId===b.variantId;
const refs=()=>Object.fromEntries(['suppliers','brands','manufacturers','departments','categories','tags'].map(k=>[k,[]]));
const empty=()=>({complete:true,version:'v1',products:[],identity:[],links:[],references:refs(),identityComplete:true,linksComplete:true,referencesComplete:true});
const time='2026-11-25T00:00:00.000Z';
function existing(t,values,version='v1'){
 const s=empty();s.version=version;
 s.products.push({...t,active:true,values:{...values}});
 const identifiers=[{kind:'SKU',exactValue:values.sku,...ev}];
 if(values.upc!==undefined)identifiers.push({kind:'UPC',exactValue:values.upc,...ev});
 if(values.supplierId!==undefined){
  s.references.suppliers.push({id:values.supplierId,name:'Synthetic supplier',...ev});
  s.links.push({...t,supplierId:values.supplierId,supplierSku:values.supplierSku,primary:true,observedAt:time,...ev});
  identifiers.push({kind:'SUPPLIER_SKU',exactValue:values.supplierSku,supplierId:values.supplierId,...ev});
 }
 s.identity.push({...t,active:true,identifiers});return s;
}
const request=(t,desired,key='request-001',expectedVersion='v1')=>({target:t,desired,requestId:key,expectedVersion});
function harness(req,facts,options={}){
 let time=now,epoch='v1',state,requests=[];
 const all=()=>{const f=facts;return [...f.executionEffects,...f.readEffects,...f.inspectEffects]};
 const narrow=({operation,tenant,environment,location,resourceType,resourceId,field})=>({operation,tenant,environment,location,resourceType,resourceId,field});
 const registry=[...new Map(all().map(e=>[e.operation,{operation:e.operation,mode:e.operation==='catalog.product.read'?'read':e.operation==='fixture.reconcile'?'inspect':'execute',required:[],approvalRequired:!['catalog.product.read','fixture.reconcile'].includes(e.operation),assurance:'business'}])).values()];
 const makeState=()=>({evidenceRef:'ev1',policyVersion:epoch,employee:{realm:'employee',id:'91001',tenant,active:true},session:{...live,id:'s1',actorId:'91001',tenant,deviceId:'d1',locked:false,method:'timeclock-pin',offsiteAllowed:false},device:{...live,id:'d1',tenant,kind:'personal',actorId:'91001'},site:{...live,id:'site1',tenant,deviceId:'d1',sessionId:'s1',verified:true,networkClass:'trusted-store'},policy:{tenant,environment:'test',version:epoch,roles:[{id:'r',active:true,rules:all().map((e,i)=>({id:'r'+i,kind:'grant',effect:narrow(e),startsAt:0,expiresAt:live.expiresAt,revoked:false}))}],assignments:[{id:'a',actorId:'91001',roleId:'r',startsAt:0,expiresAt:live.expiresAt,revoked:false}],individual:[]},approval:{id:'review-fixture',scopeDigest:security.executionScopeDigest({actor:{realm:'employee',id:'91001',tenant,environment:'test',jobId:null,jobRevision:null,delegationId:null,audience:null},executionDigest:hash(req.execution),executionEffects:facts.executionEffects}),actorId:'91001',tenant,approved:true,revoked:false,reviewerAuthorized:true,reviewerId:'employee-reviewer',expiresAt:live.expiresAt},admittedScopes:all()});
 state=makeState();
 const clock=()=>time,readPolicyVersion=async()=>epoch;
 const evaluator=security.createOfflineAuthorization({registry,readTrustedState:async()=>state,readPolicyVersion,clock,decisionMaxMs:50});
 const decide=async q=>{requests.push(q);if(options.before)await options.before(q,state);return evaluator(q)};
 return {decide,clock,readPolicyVersion,requests,get state(){return state},expire(){time=2100000;}};
}
const evidence=(snapshot,currency='USD')=>({tenant,environment:'test',location:'store-fixture',currency,evidenceRef:'ev1',snapshot});
const a='request-001',b='request-002';
const linked=(t,key,supplierId='S1',supplierSku='0009',sku='0007')=>({req:request(t,{cost:'13.00'},key),snapshot:existing(t,{name:'Old',sku,cost:'12.00',supplierId,supplierSku})});
const create=(t,key,sku,upc)=>({req:request(t,{name:'New',sku,upc},key),snapshot:empty()});

import {createSharedCatalogWriter,deriveCatalogRestoration,deriveOperationalCatalogRestoration} from '../services/lightspeed/sharedCatalogWriter.mjs';
import {createCatalogRestorationReader} from '../services/lightspeed/catalogRestorationReader.mjs';
import {createCatalogRestorationReaderM12} from '../.restoration-catalog-source/services/lightspeed/catalogRestorationProofM12.js';
import {bindHcTransactionSessionGuard} from '../.transaction-security-source/tests/fixtures/hcTransactionSessionGuard.mjs';
import {createHcInstoreSession} from '../.transaction-security-source/services/security/hcInstoreSession.mjs';
import {createSharedWriter} from '../services/lightspeed/sharedWriter.mjs';
import {createPostgresCatalogOriginals} from '../services/lightspeed/postgresCatalogOriginals.mjs';
import {createPostgresRemoteWriterStore} from '../services/lightspeed/postgresRemoteWriterStore.mjs';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
const context=Object.freeze({});
const P1='a0000000-0000-4000-8000-000000000001',P2='a0000000-0000-4000-8000-000000000002';
function rig(f,inputs,{lose=false,durable=false,transactionGuard=false,persistentOriginals=false}={}){
 const originals=new Map(),states=new Map(),permissions=new Map(),byDigest=new Map(),ack=new Map(),events=new Map(),rows=new Map();
 let writes=0,gets=0,guard=null,withdraw=()=>{};
 for(const {req,snapshot,providerId} of inputs){
  const e=evidence(snapshot),d=deriveCatalogIntentM12({tenant,actor,request:req,evidence:e});
  const approval={reference:'review-fixture',executionDigest:hash(d.execution),reviewerId:'employee-reviewer',expiresAt:2100000};
  originals.set(req.requestId,{request:structuredClone(req),evidence:structuredClone(e),approval,actor:structuredClone(actor)});
  states.set(req.requestId,providerId);const h=harness({...d,approval},d.facts);permissions.set(req.requestId,h);byDigest.set(approval.executionDigest,h);
  if(d.execution.predecessor!==null&&!rows.has(providerId))rows.set(providerId,{id:providerId,name:snapshot.products[0].values.name,sku:snapshot.products[0].values.sku,price_excluding_tax:Number(snapshot.products[0].values.retail??'0'),version:d.execution.predecessor});
 }
 const clock=()=>now;const authOptions={security,clock,readPolicyVersion:async()=> 'v1',decide:q=>transactionGuard?(guard?guard.decide(q):{allowed:false}):byDigest.get(q.executionDigest)?.decide(q)};
 const originalPort=()=>createPostgresCatalogOriginals({pool:f.pool,schema:f.schema,tenant,clock,authorize:q=>q.actor?.id===actor.id});
 const readOriginal=persistentOriginals?async q=>originalPort().readOriginal(q):({key})=>originals.get(key);
 const readFresh=({key})=>{const original=originals.get(key);if(!durable)return original.evidence;const req=original.request,row=rows.get(states.get(key));return evidence(row?existing(req.target,{name:row.name,sku:row.sku,retail:Number(row.price_excluding_tax).toFixed(2)},row.version):empty())};
 const adapter=createSharedCatalogWriter({m12:{tenant,resolveActor:ctx=>ctx===context?actor:null,readOriginal,readFresh,clock,authorizationOptions:authOptions,store:f.store},vendor:{enabled:true,connection:{domain:'fictional',token:'fixture',fetchImpl:async(url,o)=>{
  const path=new URL(url).pathname;
  if(o.method==='GET'){gets++;const row=rows.get(path.split('/').at(-1));return new Response(JSON.stringify({data:row}));}
  writes++;const eventId=o.headers['X-Request-ID'],body=JSON.parse(o.body);
  const id=o.method==='POST'?P2:path.split('/').at(-1),prior=rows.get(id),after={...(prior??{}),id,...(o.method==='POST'?body:{...body.common,...body.details}),version:'vendor-rev-'+writes};
  events.set(eventId,{id,prior:prior?.version??null,after:structuredClone(after)});
  rows.set(id,after);
  if(lose)throw Error('fictional lost response');
  return new Response(JSON.stringify({data:{id}}));
 }},
 readDispatchTarget:({command,digest})=>({verified:true,digest,tenant,target:command.target,predecessor:command.predecessor,providerId:command.predecessor===null?null:states.get(command.key),standalone:true,priceBasis:'excluding_tax'}),
 confirmDispatch:()=>true,
 recordAcknowledgement:q=>{if(durable)return f.store.recordAcknowledgement(q);ack.set(q.eventId,{verified:true,digest:q.digest,eventId:q.eventId,tenant,target:q.command.target,providerId:q.providerId});return true},
 readInspectionTarget:async q=>{if(!durable)return ack.get(q.eventId)??null;const a=await f.store.readAcknowledgement(q);return a&&states.get(q.command.key)===a.providerId?{verified:true,digest:q.digest,eventId:q.eventId,tenant,target:q.command.target,providerId:a.providerId}:null},
 confirmInspection:()=>true,
 verifyObservation:({command,digest,eventId,target,raw})=>{
  const event=events.get(eventId);if(!event||event.id!==target.providerId||event.prior!==command.predecessor||hash(event.after)!==hash(raw.data))return null;
  const values={};for(const [field,expected] of Object.entries(command.values)){const actual=field==='retail'?raw.data.price_excluding_tax:raw.data[field];if(field==='retail'?Number(expected)!==actual:expected!==actual)return null;values[field]=expected}
  return {complete:true,eventId,digest,predecessor:event.prior,revision:raw.data.version,target:command.target,values};
 }
 }});
 const readRestoration=durable?createCatalogRestorationReader({tenant,resolveActor:ctx=>ctx===context?actor:null,readOriginal,readFresh,authorizeInspection:q=>q.context===context,authorizationOptions:authOptions,store:f.store,createCatalogRestorationReaderM12,confirmProviderBinding:({originalRequestId,requestId})=>states.get(originalRequestId)===states.get(requestId)}):()=>({verified:true,domain:'catalog',requestId:'request-003',originalRequestId:'request-001',originalDigest:'a'.repeat(64),restorationDigest:'b'.repeat(64)});
 const writer=createSharedWriter({enabled:true,adapters:{catalog:adapter},authorize:q=>q.context===context,readBatch:()=>({batchId:'batch-001',domain:'catalog',requestIds:inputs.map(x=>x.req.requestId)}),readRestoration});
 async function bind(key){
  const r=originals.get(key),d=deriveCatalogIntentM12({tenant,actor,request:r.request,evidence:r.evidence});
  const intent={kind:d.proposal.plan.effect,batch:null,restoreReference:null,evidenceRef:d.facts.evidenceRef,executionDigest:hash(d.execution),approvalId:r.approval.reference,executionEffects:d.facts.executionEffects,readEffects:d.facts.readEffects,inspectEffects:d.facts.inspectEffects};
  const ops=[...new Set([...intent.executionEffects,...intent.readEffects,...intent.inspectEffects].map(x=>x.operation))];
  const policy={revision:'v1',tools:['products'],operations:ops,policy:{toolPolicies:{products:{operations:ops,policy:{fixture:true}}}}};
  const state={employeeId:actor.id,status:'ACTIVE',employmentGeneration:'e1',permissionRevision:'v1'},records=new Map();let admitted=true,pin=0,loads=0;
  const session=createHcInstoreSession({enabled:true,identity:{verifyPin:()=>{pin++;return {status:'VERIFIED',employee:{id:actor.id,active:true,employeeNumber:null}}},checkActive:()=>{throw Error('routine identity forbidden')}},store:{insert:r=>{records.set(r.key,structuredClone(r));return true},get:k=>structuredClone(records.get(k)??null),revoke:()=>true,touch:()=>false},verifyContext:()=>admitted?{tenant,environment:'test',site:'store-fixture',device:'desk',audience:'tools',generation:'g1'}:null,admitLogin:()=>true,now:clock,requestMaxMs:5000,continuousSession:{readState:()=>state,loadPermissions:()=>{loads++;return policy}}});
  const req={},login=await session.login(req,{employeeId:actor.id,pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
  guard=await bindHcTransactionSessionGuard({enabled:true,environment:'test',session,request:req,token:login.token,resolveTool:()=> 'products',readReviewedIntent:()=>intent,verifyIntent:()=>true,decide:q=>byDigest.get(q.executionDigest)?.decide(q)});withdraw=()=>{admitted=false};return {bound:!!guard,pin,loads};
 }
 async function persist(){for(const original of originals.values())assert.equal((await originalPort().stage({context,actor,original})).state,'verified')}
 return {bind,persist,withdraw:()=>withdraw(),readRestoration,writer,q:requestId=>({context,domain:'catalog',requestId}),counts:()=>({writes,gets}),rows,permissions};
}
const update={req:request(target(),{retail:'12.50'},a),snapshot:existing(target(),{name:'Kit',sku:'0007',retail:'10.00'}),providerId:P1};
const creation={req:request(target('P2'),{name:'New',sku:'0010'},b),snapshot:empty(),providerId:P2};
test('actual M12 + disposable PG reservation + shared writer + canonical transport: sequential bulk and replay',()=>withRemoteM7Pg(async f=>{
 const h=rig(f,[update,creation]),r=await h.writer.bulk({context,domain:'catalog',batchId:'batch-001'});
 assert.equal(r.state,'verified');assert.deepEqual(r.items.map(x=>x.state),['verified','verified']);assert.deepEqual(h.counts(),{writes:2,gets:2});assert.equal(h.rows.get(P1).price_excluding_tax,12.5);assert.equal(h.rows.get(P2).sku,'0010');
 assert.equal((await h.writer.execute(h.q(a))).state,'verified');assert.deepEqual(h.counts(),{writes:2,gets:2});assert.equal((await f.counts()).commands,2);
}));
test('actual M12 unknown acknowledgement retains reservation and forbids redispatch',()=>withRemoteM7Pg(async f=>{
 const h=rig(f,[update,creation],{lose:true});const r=await h.writer.bulk({context,domain:'catalog',batchId:'batch-001'});assert.equal(r.state,'partial');assert.equal(r.items[0].state,'unknown');assert.deepEqual(r.notAttempted,[b]);assert.equal((await h.writer.execute(h.q(a))).state,'unknown');assert.equal((await h.writer.reconcile(h.q(a))).state,'unknown');assert.deepEqual(h.counts(),{writes:1,gets:0});assert.equal((await f.counts()).commands,1);
}));
test('existing permanent reservations correctly block a successor restore until reviewed release semantics exist',()=>withRemoteM7Pg(async f=>{
 const restoration={req:request(target(),{retail:'10.00'},'request-003','vendor-rev-1'),snapshot:existing(target(),{name:'Kit',sku:'0007',retail:'12.50'},'vendor-rev-1'),providerId:P1};
 const h=rig(f,[update,restoration]);assert.equal((await h.writer.execute(h.q(a))).state,'verified');
 const r=await h.writer.restore({...h.q('request-003'),originalRequestId:a});assert.equal(r.state,'conflict');assert.equal(h.counts().writes,1);
}));

async function withOperationalLedger(work){
 const uri=process.env.HC_TEST_DATABASE_URL,u=new URL(uri);if(!['postgres:','postgresql:'].includes(u.protocol)||!['localhost','127.0.0.1'].includes(u.hostname)||u.pathname!=='/hc_test'||u.username!=='hc_test'||u.search||u.hash)throw Error('Disposable database required');
 const pool=new pg.Pool({connectionString:uri,max:8}),schema='writer_test_'+randomUUID().replaceAll('-','');
 try{
  const migration=await readFile(new URL('../db/shared_writer_remote_ledger.sql',import.meta.url),'utf8');
  await pool.query(migration.replaceAll('hc_shared_writer',schema));
  const make=()=>createPostgresRemoteWriterStore({pool,schema});
  const counts=async()=>Object.fromEntries(await Promise.all(['commands','reservations','audit'].map(async n=>[n,Number((await pool.query('SELECT count(*) FROM '+schema+'.'+n)).rows[0].count)])));
  await work({store:make(),make,counts,pool,schema});
 }finally{try{await pool.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE')}finally{await pool.end()}}
}
test('operational ledger candidate: verified successor restoration through M12, durable acknowledgement and immutable old receipt',()=>withOperationalLedger(async f=>{
 const currentEvidence=evidence(existing(target(),{name:'Kit',sku:'0007',retail:'12.50'},'vendor-rev-1'));
 const originalEvidence=evidence(update.snapshot),d=deriveCatalogIntentM12({tenant,actor,request:update.req,evidence:originalEvidence});
 const original={request:update.req,evidence:originalEvidence,actor,approval:{executionDigest:hash(d.execution)}};
 const receipt={eventId:randomUUID(),revision:'vendor-rev-1'},restorationPlan=deriveCatalogRestoration({tenant,actor,original,receipt,currentEvidence,requestId:'request-003'});
 assert.deepEqual(restorationPlan.request.desired,{retail:'10.00'});assert.equal(restorationPlan.approvalRequired,true);
 assert.throws(()=>deriveCatalogRestoration({tenant,actor,original,receipt:{...receipt,revision:'wrong'},currentEvidence,requestId:'request-003'}));
 const restoration={req:restorationPlan.request,snapshot:currentEvidence.snapshot,providerId:P1};
 const h=rig(f,[update,restoration],{durable:true,persistentOriginals:true});await h.persist();const a1=await h.writer.execute(h.q(a));assert.equal(a1.state,'verified');
 const persisted=(await f.pool.query('SELECT * FROM '+f.schema+'.commands WHERE key=$1',[a])).rows[0];assert.equal(persisted.acknowledgement.providerId,P1);
 // Recreated store instance independently reads the same durable command receipt.
 const old=await f.make().lookup({tenant,key:a,digest:persisted.digest,approvalDigest:persisted.approval_digest});assert.equal(old.receipt.revision,'vendor-rev-1');
 const exactPlan=deriveCatalogRestoration({tenant,actor,original,receipt:old.receipt,currentEvidence,requestId:'request-003'});assert.equal(exactPlan.executionDigest,restorationPlan.executionDigest);
 const proof=await h.readRestoration({...h.q('request-003'),originalRequestId:a});assert.equal(proof?.originalDigest,hash(d.execution));assert.equal(proof?.restorationDigest,restorationPlan.executionDigest);
 const restored=await h.writer.restore({...h.q('request-003'),originalRequestId:a});assert.equal(restored.state,'verified');assert.equal(h.rows.get(P1).price_excluding_tax,10);assert.deepEqual(h.counts(),{writes:2,gets:2});
 const replay=await h.writer.execute(h.q(a));assert.equal(replay.state,'verified');assert.equal(h.counts().writes,2);assert.equal((await f.make().lookup({tenant,key:a,digest:persisted.digest,approvalDigest:persisted.approval_digest})).receipt.revision,'vendor-rev-1');
 const current=(await f.pool.query('SELECT key FROM '+f.schema+'.reservations WHERE tenant=$1 AND identity=$2',[tenant,JSON.stringify(['target','P1',null])])).rows[0];assert.equal(current.key,'request-003');
 await assert.rejects(f.pool.query('DELETE FROM '+f.schema+'.audit'));
}));
const meta=(k,keys,d='d')=>({tenant,key:k,digest:d.repeat(64),approvalDigest:'a'.repeat(64),keys});
const keys=(p,revision,sku='0007')=>[['target',p,null],...(revision===null?[]:[['revision',p,null,revision]]),['sku',sku]];
test('verified predecessor transfer is serialized; stale and foreign target conflicts, unresolved hold persists',()=>withOperationalLedger(async f=>{
 const s=f.store,first=meta('request-010',keys('P1','r1'));
 assert.equal((await s.reserve(first)).state,'claimed');const eventId=randomUUID();await s.beginDispatch({...first,eventId});
 await s.mark({...first,state:'verified',receipt:{eventId,revision:'r2'}});
 assert.equal((await s.reserve(meta('request-011',keys('P1','r1')))).state,'conflict');
 assert.equal((await s.reserve(meta('request-012',keys('P2','r2')))).state,'conflict');
 const next=meta('request-013',keys('P1','r2')),other=meta('request-014',keys('P1','r2'));
 const results=await Promise.all([s.reserve(next),s.reserve(other)]);assert.deepEqual(results.map(r=>r.state).sort(),['claimed','conflict']);const winner=results[0].state==='claimed'?next:other;
 const e=randomUUID();await s.beginDispatch({...winner,eventId:e});await s.mark({...winner,state:'unknown'});
 assert.equal((await f.make().reserve(meta('request-015',keys('P1','r2')))).state,'conflict');assert.equal((await s.reserve(meta('request-016',keys('P1','r3')))).state,'conflict');
 assert.equal((await f.counts()).commands,2);
}));

test('released Security session guard and existing M12 agree on name-only edit; missing retail field effect remains denied',()=>withOperationalLedger(async f=>{
 const n={req:request(target(),{name:'Renamed'},a),snapshot:update.snapshot,providerId:P1};
 const h=rig(f,[n],{durable:true,transactionGuard:true});assert.deepEqual(await h.bind(a),{bound:true,pin:1,loads:1});assert.equal((await h.writer.execute(h.q(a))).state,'verified');assert.equal(h.rows.get(P1).name,'Renamed');h.withdraw();assert.equal((await h.writer.execute(h.q(a))).state,'undisclosed');assert.equal(h.counts().writes,1);
 const blocked=rig(f,[{...update,req:{...update.req,requestId:b}}],{durable:true,transactionGuard:true});assert.deepEqual(await blocked.bind(b),{bound:false,pin:1,loads:1});assert.equal((await blocked.writer.execute(blocked.q(b))).state,'undisclosed');assert.equal(blocked.counts().writes,0);
}));

test('R3 immutable admitted original records persist across new port instances, exact key conflict and actor denial',()=>withOperationalLedger(async f=>{
 const clock=()=>now,createPort=()=>createPostgresCatalogOriginals({pool:f.pool,schema:f.schema,tenant,clock,authorize:q=>q.actor.id===actor.id});
 const e=evidence(update.snapshot),d=deriveCatalogIntentM12({tenant,actor,request:update.req,evidence:e});
 const original={request:update.req,evidence:e,actor,approval:{reference:'review-fixture',executionDigest:hash(d.execution),reviewerId:'employee-reviewer',expiresAt:2100000}};
 const p=createPort(),r=await p.stage({context,actor,original});assert.equal(r.state,'verified');assert.equal((await p.stage({context,actor,original})).state,'verified');
 const fresh=createPort();assert.deepEqual(await fresh.readOriginal({tenant,key:a,actor}),original);
 const changed=structuredClone(original);changed.approval.reference='changed-review';assert.equal((await fresh.stage({context,actor,original:changed})).state,'conflict');
 assert.equal(await fresh.readOriginal({tenant,key:a,actor:{...actor,id:'91002'}}),null);assert.equal(await fresh.readOriginal({tenant:'wrong',key:a,actor}),null);
 await assert.rejects(f.pool.query('DELETE FROM '+f.schema+'.catalog_originals'));
 const stored=await f.pool.query('SELECT count(*)::int AS n FROM '+f.schema+'.catalog_originals');assert.equal(stored.rows[0].n,1);
}));


import {createAuthorizedCatalogWriter} from '../services/lightspeed/authorizedCatalogWriter.mjs';
import {bindHcSharedWriterAuthority,hcSharedWriterDecisionContract} from '../.transaction-security-source/services/security/hcSharedWriterAuthority.mjs';
import {createCatalogDomainAdapterM12} from '../services/lightspeed/productCatalogAdapterM12.js';
test('R3 actual server authority composition denies current legacy inspection/effect derivations before dispatch',()=>withOperationalLedger(async f=>{
 const clock=()=>now,requestContext={},scope={tenant,environment:'test',site:'store-fixture',device:'desk',audience:'tools',generation:'g1'};
 const records=new Map(),staged=new Map();let calls=0,pins=0,loads=0;
 const ops=new Set(['catalog.product.price.modify','catalog.product.identity.modify','catalog.product.result.inspect']);
 for(const [key,desired] of [[a,{name:'Renamed'}],[b,{retail:'12.50'}]]){
  const req=request(target(),desired,key),e=evidence(update.snapshot),d=deriveCatalogIntentM12({tenant,actor,request:req,evidence:e});
  for(const effect of [...d.facts.executionEffects,...d.facts.readEffects,...d.facts.inspectEffects])ops.add(effect.operation);
  staged.set(key,{request:req,evidence:e,actor,approval:{reference:'review-fixture',executionDigest:hash(d.execution),reviewerId:'91002',expiresAt:2100000}});
 }
 const operations=[...ops],policy={revision:'v1',tools:['products'],operations,policy:{toolPolicies:{products:{operations,policy:{}}}}};
 const session=createHcInstoreSession({enabled:true,identity:{verifyPin:()=>{pins++;return {status:'VERIFIED',employee:{id:actor.id,active:true,employeeNumber:null}}},checkActive:()=>{throw Error('routine identity forbidden')}},store:{insert:r=>{records.set(r.key,structuredClone(r));return true},get:k=>structuredClone(records.get(k)??null),revoke:()=>true,touch:()=>false},verifyContext:()=>scope,admitLogin:()=>true,now:clock,requestMaxMs:5000,continuousSession:{readState:()=>({employeeId:actor.id,status:'ACTIVE',employmentGeneration:'e1',permissionRevision:'v1'}),loadPermissions:()=>{loads++;return policy}}});
 const login=await session.login(requestContext,{employeeId:actor.id,pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
 const invoke=createAuthorizedCatalogWriter({enabled:true,tenant,session,resolveTool:()=> 'products',bindHcSharedWriterAuthority,deriveIntent:deriveCatalogIntentM12,createCatalogAdapter:createCatalogDomainAdapterM12,createCatalogRestorationReaderM12,readOriginal:({key})=>staged.get(key),readFresh:({key})=>staged.get(key).evidence,readReviewedUsage:()=>({usage:'individual',batchId:null,originalRequestId:null}),readBatch:()=>null,verifyEvidence:()=>true,readGrant:(q,p)=>({...q,revision:p.revision,allowed:true,restricted:false}),confirmProviderBinding:()=>true,store:f.store,clock,vendor:{securityContract:hcSharedWriterDecisionContract,connection:{domain:'fictional',token:'fixture',fetchImpl:()=>{calls++;throw Error('must not access provider')}},readDispatchTarget:()=>null,readInspectionTarget:()=>null,verifyObservation:()=>null}});
 for(const requestId of [a,b])assert.equal((await invoke({request:requestContext,token:login.token,invocation:{mode:'execute',requestId,batchId:null,originalRequestId:null}})).state,'undisclosed');
 assert.equal(calls,0);assert.equal((await f.counts()).commands,0);assert.equal(pins,1);assert.equal(loads,1);
 assert.equal((await createAuthorizedCatalogWriter()()).state,'undisclosed');
}));

import {createOperationalPostgresCatalogOriginals} from '../services/lightspeed/postgresCatalogOriginals.mjs';
import {deriveOperationalCatalogIntentM12} from '../.restoration-catalog-source/services/lightspeed/productCatalogAdapterM12.js';
test('operational original admission is immutable and profile-separated even when raw name-only digest matches legacy',()=>withOperationalLedger(async f=>{
 const auth=[];const options={pool:f.pool,schema:f.schema,tenant,clock:()=>now,authorize:q=>{auth.push(q);return q.actor.id===actor.id}};
 const legacy=createPostgresCatalogOriginals(options);
 const operational=()=>createOperationalPostgresCatalogOriginals({...options,deriveIntent:deriveOperationalCatalogIntentM12});
 function make(key,desired){
  const req=request(target(),desired,key),e=evidence(update.snapshot),d=deriveOperationalCatalogIntentM12({tenant,actor,request:req,evidence:e});
  return {request:req,evidence:e,actor,approval:{reference:'review-fixture',executionDigest:hash(d.execution),reviewerId:'91002',expiresAt:2100000}};
 }
 const old=make(a,{name:'Renamed'});
 assert.equal(hash(deriveCatalogIntentM12({tenant,actor,request:old.request,evidence:old.evidence}).execution),old.approval.executionDigest);
 assert.equal((await legacy.stage({context,actor,original:old})).state,'verified');
 assert.equal(await operational().readOriginal({tenant,key:a,actor}),null);
 assert.equal((await operational().stage({context,actor,original:old})).state,'conflict');
 const next=make(b,{name:'Renamed'});assert.equal((await operational().stage({context,actor,original:next})).state,'verified');
 assert.equal((await operational().stage({context,actor,original:next})).state,'verified');
 assert.deepEqual(await operational().readOriginal({tenant,key:b,actor}),next);
 assert.equal(await legacy.readOriginal({tenant,key:b,actor}),null);
 assert.equal((await legacy.stage({context,actor,original:next})).state,'conflict');
 const price=make('request-004',{retail:'12.50'});assert.equal((await operational().stage({context,actor,original:price})).state,'verified');
 assert.deepEqual(await operational().readOriginal({tenant,key:'request-004',actor}),price);
 const forged=createOperationalPostgresCatalogOriginals({...options,deriveIntent:deriveCatalogIntentM12});
 assert.equal((await forged.stage({context,actor,original:old})).state,'undisclosed');
 assert.ok(auth.some(q=>q.stage==='read-disclose'&&q.derivationProfile==='hc.catalog.operational/1'&&/^[a-f0-9]{64}$/.test(q.sourceDigest)));
 assert.equal((await f.pool.query('SELECT count(*)::int AS n FROM '+f.schema+'.catalog_originals')).rows[0].n,3);
}));

import {createAuthorizationM8} from '../services/lightspeed/authorizationM8.js';
import {createOperationalCatalogDomainAdapterM12} from '../.restoration-catalog-source/services/lightspeed/productCatalogAdapterM12.js';
test('M8-bound acknowledgement rejects different command at identical target/key/event and wrong approval',()=>withOperationalLedger(async f=>{
 const e=evidence(update.snapshot),derive=(name)=>deriveOperationalCatalogIntentM12({tenant,actor,request:request(target(),{name},a),evidence:e});
 async function binding(d){
  const digest=hash(d.execution),approval={reference:'review-fixture',executionDigest:digest,reviewerId:'91002',expiresAt:2100000};
  const auth=createAuthorizationM8({security:hcSharedWriterDecisionContract,clock:()=>now,decide:()=>({allowed:false}),readPolicyVersion:()=>null,deriveScope:()=>d.facts});
  const bound=await auth.bindScope({command:d.execution,digest,approval,reads:d.readEffects,inspects:d.inspectEffects});
  return {command:d.execution,digest,persistenceDigest:bound.persistenceDigest,approvalDigest:hash(approval)};
 }
 const right=await binding(derive('Renamed')),wrong=await binding(derive('Different')),eventId=randomUUID(),planDigest='c'.repeat(64);
 const meta={tenant,key:a,digest:right.persistenceDigest,approvalDigest:right.approvalDigest,keys:right.command.reservationKeys};
 assert.equal((await f.store.reserve(meta)).state,'claimed');await f.store.beginDispatch({...meta,eventId});
 assert.deepEqual(await f.store.readBoundAcknowledgement({...right,eventId}),{state:'absent'});
 assert.equal(await f.store.recordBoundAcknowledgement({...wrong,eventId,providerId:P1,planDigest}),false);
 assert.equal(await f.store.recordBoundAcknowledgement({...right,eventId,providerId:P1,planDigest,approvalDigest:'b'.repeat(64)}),false);
 assert.deepEqual(await f.store.readBoundAcknowledgement({...right,eventId}),{state:'absent'});
 const ack={...right,eventId,providerId:P1,planDigest};
 assert.equal(await f.store.recordBoundAcknowledgement(ack),true);assert.equal(await f.store.recordBoundAcknowledgement(ack),true);
 assert.equal(await f.store.recordBoundAcknowledgement({...ack,planDigest:'d'.repeat(64)}),false);
 assert.equal(await f.store.readBoundAcknowledgement({...wrong,eventId}),null);
 assert.equal((await f.store.readBoundAcknowledgement({...right,eventId})).acknowledgement.providerId,P1);
}));

test('exact operational Catalog and current Security writer bind individual edit to durable original and M8 acknowledgement',()=>withOperationalLedger(async f=>{
 const clock=()=>now,requestContext={},scope={tenant,environment:'test',site:'store-fixture',device:'desk',audience:'tools',generation:'g1'};
 const records=new Map(),events=new Map();let sends=0,gets=0,pins=0,loads=0,admitted=true,allowPrice=true;
 const row={id:P1,family_id:P2,name:'Kit',sku:'0007',prices:{price_excluding_tax:'10.00'},version:'v1'};
 const req=request(target(),{retail:'12.50'},a),e=evidence(update.snapshot),d=deriveOperationalCatalogIntentM12({tenant,actor,request:req,evidence:e});
 const original={request:req,evidence:e,actor,approval:{reference:'review-fixture',executionDigest:hash(d.execution),reviewerId:'91002',expiresAt:2100000}};
 const port=createOperationalPostgresCatalogOriginals({pool:f.pool,schema:f.schema,tenant,clock,deriveIntent:deriveOperationalCatalogIntentM12,authorize:q=>q.actor.id===actor.id});
 assert.equal((await port.stage({context,actor,original})).state,'verified');
 const operations=[...new Set([...d.facts.executionEffects,...d.facts.readEffects,...d.facts.inspectEffects].map(x=>x.operation))];
 const policy={revision:'v1',tools:['products'],operations,policy:{toolPolicies:{products:{operations,policy:{}}}}};
 const session=createHcInstoreSession({enabled:true,identity:{verifyPin:()=>{pins++;return {status:'VERIFIED',employee:{id:actor.id,active:true,employeeNumber:null}}},checkActive:()=>{throw Error('routine identity forbidden')}},store:{insert:r=>{records.set(r.key,structuredClone(r));return true},get:k=>structuredClone(records.get(k)??null),revoke:()=>true,touch:()=>false},verifyContext:()=>admitted?scope:null,admitLogin:()=>true,now:clock,requestMaxMs:5000,continuousSession:{readState:()=>({employeeId:actor.id,status:'ACTIVE',employmentGeneration:'e1',permissionRevision:'v1'}),loadPermissions:()=>{loads++;return policy}}});
 const login=await session.login(requestContext,{employeeId:actor.id,pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
 const invoke=createAuthorizedCatalogWriter({enabled:true,tenant,session,resolveTool:()=> 'products',bindHcSharedWriterAuthority,deriveIntent:deriveOperationalCatalogIntentM12,createCatalogAdapter:createOperationalCatalogDomainAdapterM12,createCatalogRestorationReaderM12,readOriginal:port.readOriginal,readFresh:()=>evidence(existing(target(),{name:row.name,sku:row.sku,retail:row.prices.price_excluding_tax},row.version)),readReviewedUsage:()=>({usage:'individual',batchId:null,originalRequestId:null}),readBatch:()=>null,verifyEvidence:()=>true,readGrant:(q,p)=>({...q,revision:p.revision,allowed:allowPrice||q.effect?.operation!=='catalog.product.price.modify',restricted:false}),confirmProviderBinding:()=>true,store:f.store,clock,vendor:{securityContract:hcSharedWriterDecisionContract,apiVersion:'2026-10',
 connection:{domain:'fictional',token:'fixture',fetchImpl:async(url,o)=>{
  assert.equal(new URL(url).pathname,'/api/2026-10/products/'+P1);
  if(o.method==='GET'){gets++;return new Response(JSON.stringify({data:row}))}
  sends++;const body=JSON.parse(o.body),prior=row.version;assert.equal(o.method,'PATCH');Object.assign(row,body,{version:'vendor-rev-1'});
  events.set(o.headers['X-Request-ID'],{prior,after:structuredClone(row)});return new Response(JSON.stringify({data:{id:P1}}));
 }},
 readDispatchTarget:({command,digest})=>({verified:true,digest,tenant,target:command.target,predecessor:command.predecessor,providerId:P1,familyId:P2,standalone:true,priceBasis:'excluding_tax'}),
 readInspectionTarget:({command,digest,eventId})=>events.has(eventId)?{verified:true,digest,eventId,tenant,target:command.target,providerId:P1}:null,
 verifyObservation:({command,digest,eventId,target:binding,raw})=>{const event=events.get(eventId);if(!event||hash(event.after)!==hash(raw.data)||event.prior!==command.predecessor||raw.data.id!==binding.providerId||raw.data.prices.price_excluding_tax!=='12.50')return null;return {complete:true,eventId,digest,predecessor:event.prior,revision:raw.data.version,target:command.target,values:{retail:'12.50'}}}
 }});
 const call=()=>invoke({request:requestContext,token:login.token,invocation:{mode:'execute',requestId:a,batchId:null,originalRequestId:null}});
 allowPrice=false;assert.equal((await call()).state,'undisclosed');assert.equal(sends,0);assert.equal((await f.counts()).commands,0);
 allowPrice=true;const result=await call();assert.equal(result.state,'verified',JSON.stringify(result));assert.equal(sends,1);assert.equal(gets,1);
 const durable=(await f.pool.query('SELECT * FROM '+f.schema+'.commands WHERE key=$1',[a])).rows[0];assert.equal(durable.state,'verified');assert.notEqual(durable.digest,hash(d.execution));assert.equal(durable.acknowledgement.executionDigest,hash(d.execution));assert.equal(durable.acknowledgement.providerId,P1);
 assert.equal((await call()).state,'verified');assert.equal(sends,1);assert.equal(gets,1);admitted=false;assert.equal((await call()).state,'undisclosed');assert.equal(sends,1);assert.equal(pins,1);assert.equal(loads,1);
}));

test('operational restoration staging uses paired owner derivation and never accepts a stale or legacy price plan',()=>{
 const req=request(target(),{retail:'12.50'},a),e=evidence(update.snapshot),d=deriveOperationalCatalogIntentM12({tenant,actor,request:req,evidence:e});
 const original={request:req,evidence:e,actor,approval:{reference:'review-fixture',executionDigest:hash(d.execution),reviewerId:'91002',expiresAt:2100000}};
 const receipt={eventId:randomUUID(),revision:'vendor-rev-1'},currentEvidence=evidence(existing(target(),{name:'Kit',sku:'0007',retail:'12.50'},receipt.revision));
 const input={tenant,actor,original,receipt,currentEvidence,requestId:'restore-operational-01'};
 const p=deriveOperationalCatalogRestoration({...input,deriveIntent:deriveOperationalCatalogIntentM12});
 assert.deepEqual(p.request.desired,{retail:'10.00'});assert.equal(p.approvalRequired,true);assert.equal(p.originalExecutionDigest,hash(d.execution));
 assert.equal(p.executionDigest,hash(deriveOperationalCatalogIntentM12({tenant,actor,request:p.request,evidence:currentEvidence}).execution));
 assert.throws(()=>deriveOperationalCatalogRestoration({...input,deriveIntent:deriveCatalogIntentM12}),/Operational derivation/);
 assert.throws(()=>deriveCatalogRestoration(input));
 assert.throws(()=>deriveOperationalCatalogRestoration({...input,deriveIntent:deriveOperationalCatalogIntentM12,receipt:{...receipt,revision:'wrong'}}));
 assert.throws(()=>deriveOperationalCatalogRestoration({...input,deriveIntent:deriveOperationalCatalogIntentM12,currentEvidence:evidence(existing(target(),{name:'Kit',sku:'0007',retail:'13.00'},receipt.revision))}));
});

import {planModernCatalogVendorWrite,createCatalogVendorCallbacks} from '../services/lightspeed/sharedCatalogWriter.mjs';
import {planCustomerVendorWrite,createCustomerVendorCallbacks} from '../services/lightspeed/customerVendorWriter.mjs';
test('October product writer dispatches exact decimal and family changes through the existing guarded callbacks',async()=>{
 const calls=[],acks=[];const familyId=P2;
 let row={id:P1,family_id:familyId,prices:{price_excluding_tax:'10.00'}},family={id:familyId,name:'Old'};
 let allow=true;
 const vendor=createCatalogVendorCallbacks({enabled:true,apiVersion:'2026-10',connection:{domain:'fictional',token:'fixture',fetchImpl:async(url,o)=>{
  const p=new URL(url).pathname;calls.push([o.method,p,o.body?JSON.parse(o.body):null]);assert.equal(o.redirect,'error');
  if(o.method==='PATCH'){const b=JSON.parse(o.body);if(p.includes('product_families')){family={...family,...b};return new Response(JSON.stringify({data:{id:familyId}}))}row={...row,...b};return new Response(JSON.stringify({data:{id:P1}}))}
  return new Response(JSON.stringify({data:p.endsWith('/family')?family:row}));
 }},readDispatchTarget:q=>({verified:true,digest:q.digest,tenant,target:q.command.target,predecessor:q.command.predecessor,providerId:P1,familyId,standalone:true,priceBasis:'excluding_tax'}),confirmDispatch:()=>allow,recordAcknowledgement:q=>{acks.push(q);return true},readInspectionTarget:q=>({verified:true,digest:q.digest,eventId:q.eventId,tenant,target:q.command.target,providerId:P1}),confirmInspection:()=>true,verifyObservation:q=>({complete:true,eventId:q.eventId,digest:q.digest,predecessor:q.command.predecessor,revision:'v2',target:q.command.target,values:q.command.values})});
 const cmd=values=>({version:'core.remote.v7',environment:'test',tenant,target:target(),predecessor:'v1',values});
 for(const values of [{retail:'12.50'},{name:'Updated'}]){
  const command=cmd(values),q={command,digest:hash(command),eventId:randomUUID()};
  await vendor.dispatch(q);assert.ok(await vendor.observe(q));assert.equal(acks.at(-1).providerId,P1);
 }
 assert.deepEqual(calls[0],['PATCH','/api/2026-10/products/'+P1,{prices:{price_excluding_tax:'12.50'}}]);
 assert.ok(calls.some(x=>x[0]==='PATCH'&&x[1]==='/api/2026-10/product_families/'+P2));
 const command={...cmd({name:'New',sku:'00007',retail:'5.25'}),predecessor:null},digest=hash(command);
 const p=planModernCatalogVendorWrite({command,digest,target:{verified:true,digest,tenant,target:command.target,predecessor:null,providerId:null,familyId:null,standalone:true,priceBasis:'excluding_tax'}});
 assert.deepEqual(p.body,{classification:'STANDARD',name:'New',products:[{codes:[{type:'CUSTOM',code:'00007'}],prices:{price_excluding_tax:'5.25'}}]});
 const skuCommand=cmd({sku:'00008',retail:'13.25'}),skuDigest=hash(skuCommand);
 const codeBinding={complete:true,oldSku:'00007',codes:[{type:'CUSTOM',code:'00007'},{type:'UPC',code:'000123456789'},{type:'CUSTOM',code:'OTHER'}]};
 const skuTarget={verified:true,digest:skuDigest,tenant,target:skuCommand.target,predecessor:'v1',providerId:P1,familyId:P2,standalone:true,priceBasis:'excluding_tax',codeBinding};
 assert.deepEqual(planModernCatalogVendorWrite({command:skuCommand,digest:skuDigest,target:skuTarget}).body,{prices:{price_excluding_tax:'13.25'},codes:[{type:'CUSTOM',code:'00008'},{type:'UPC',code:'000123456789'},{type:'CUSTOM',code:'OTHER'}]});
 assert.throws(()=>planModernCatalogVendorWrite({command:skuCommand,digest:skuDigest,target:{...skuTarget,codeBinding:{...codeBinding,complete:false}}}));
 allow=false;const denied=cmd({retail:'13.00'}),before=calls.length;
 await assert.rejects(()=>vendor.dispatch({command:denied,digest:hash(denied),eventId:randomUUID()}));assert.equal(calls.length,before);
});
test('October customer update uses exact customer ID and preserves required names, then reads back',async()=>{
 const calls=[];let row={id:P1,first_name:'Fixture',last_name:'Customer',email:'old@example.invalid',phone:'0000',do_not_email:true},allow=true,ack;
 const command={tenant,requestId:'customer-001',customerId:'C1',providerId:P1,predecessor:'v1',values:{email:'new@example.invalid',phone:'00123'}},digest=hash(command),eventId=randomUUID();
 const vendor=createCustomerVendorCallbacks({connection:{domain:'fictional',token:'fixture',fetchImpl:async(url,o)=>{const path=new URL(url).pathname;calls.push([o.method,path,o.body?JSON.parse(o.body):null]);assert.equal(path,'/api/2026-10/customers/'+P1);if(o.method==='PUT')row={...row,...JSON.parse(o.body)};return new Response(JSON.stringify({data:row}))}},readDispatchTarget:()=>({verified:true,digest,providerId:P1,predecessor:'v1',before:row}),confirmDispatch:()=>allow,recordAcknowledgement:q=>{ack=q;return true},readInspectionTarget:()=>({verified:true,digest,eventId,providerId:P1}),confirmInspection:()=>true,verifyObservation:()=>({complete:true,digest,eventId,predecessor:'v1',revision:'v2',customerId:'C1',values:command.values})});
 const q={command,digest,eventId};
 allow=false;await assert.rejects(()=>vendor.dispatch(q));assert.equal(calls.length,0);allow=true;
 await vendor.dispatch(q);assert.equal(ack.providerId,P1);assert.deepEqual(calls[0],['PUT','/api/2026-10/customers/'+P1,{first_name:'Fixture',last_name:'Customer',email:'new@example.invalid',phone:'00123'}]);
 assert.deepEqual(await vendor.observe(q),{eventId,revision:'v2'});assert.equal(row.do_not_email,true);row.email='different@example.invalid';assert.equal(await vendor.observe(q),null);
 const prohibited={...command,values:{on_account_limit:500}};assert.throws(()=>planCustomerVendorWrite({command:prohibited,digest:hash(prohibited),before:row}));
});

import {createCoreCatalogWriteDomainRoute} from '../services/lightspeed/coreProductDomainRoute.mjs';
test('modern 2026-10 price write through current Security, M8, durable PG and exact readback',()=>withOperationalLedger(async f=>{
 const started=Date.now(),clock=()=>now+(Date.now()-started),requestContext={},scope={tenant,environment:'test',site:'store-fixture',device:'desk',audience:'tools',generation:'g1'};
 const records=new Map(),events=new Map();let sends=0,gets=0,pins=0,loads=0,admitted=true,allowPrice=true;
 const row={id:P1,name:'Kit',sku:'0007',prices:{price_excluding_tax:'10.00'},version:'v1'};
 const req=request(target(),{retail:'12.50'},a),e=evidence(update.snapshot),d=deriveOperationalCatalogIntentM12({tenant,actor,request:req,evidence:e});
 const original={request:req,evidence:e,actor,approval:{reference:'review-fixture',executionDigest:hash(d.execution),reviewerId:'91002',expiresAt:2100000}};
 const port=createOperationalPostgresCatalogOriginals({pool:f.pool,schema:f.schema,tenant,clock,deriveIntent:deriveOperationalCatalogIntentM12,authorize:q=>q.actor.id===actor.id});
 assert.equal((await port.stage({context,actor,original})).state,'verified');
 const operations=[...new Set([...d.facts.executionEffects,...d.facts.readEffects,...d.facts.inspectEffects].map(x=>x.operation))];
 const policy={revision:'v1',tools:['products'],operations,policy:{toolPolicies:{products:{operations,policy:{}}}}};
 const session=createHcInstoreSession({enabled:true,identity:{verifyPin:()=>{pins++;return {status:'VERIFIED',employee:{id:actor.id,active:true,employeeNumber:null}}},checkActive:()=>{throw Error('routine identity forbidden')}},store:{insert:r=>{records.set(r.key,structuredClone(r));return true},get:k=>structuredClone(records.get(k)??null),revoke:()=>true,touch:()=>false},verifyContext:()=>admitted?scope:null,admitLogin:()=>true,now:clock,requestMaxMs:5000,continuousSession:{readState:()=>({employeeId:actor.id,status:'ACTIVE',employmentGeneration:'e1',permissionRevision:'v1'}),loadPermissions:()=>{loads++;return policy}}});
 const login=await session.login(requestContext,{employeeId:actor.id,pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
 const route=createCoreCatalogWriteDomainRoute({createWriter:({session,resolveTool})=>createAuthorizedCatalogWriter({enabled:true,tenant,session,resolveTool,bindHcSharedWriterAuthority,deriveIntent:deriveOperationalCatalogIntentM12,createCatalogAdapter:createOperationalCatalogDomainAdapterM12,createCatalogRestorationReaderM12,readOriginal:port.readOriginal,readFresh:()=>evidence(existing(target(),{name:row.name,sku:row.sku,retail:row.prices.price_excluding_tax},row.version)),readReviewedUsage:()=>({usage:'individual',batchId:null,originalRequestId:null}),readBatch:()=>null,verifyEvidence:()=>true,readGrant:(q,p)=>({...q,revision:p.revision,allowed:allowPrice||q.effect?.operation!=='catalog.product.price.modify',restricted:false}),confirmProviderBinding:()=>true,store:f.store,clock,vendor:{apiVersion:'2026-10',securityContract:hcSharedWriterDecisionContract,
 connection:{domain:'fictional',token:'fixture',fetchImpl:async(url,o)=>{
  assert.equal(new URL(url).pathname,'/api/2026-10/products/'+P1);
  if(o.method==='GET'){gets++;return new Response(JSON.stringify({data:row}))}
  sends++;assert.equal(o.method,'PATCH');const body=JSON.parse(o.body),prior=row.version;assert.deepEqual(body,{prices:{price_excluding_tax:'12.50'}});row.prices={...row.prices,...body.prices};row.version='vendor-rev-1';
  events.set(o.headers['X-Request-ID'],{prior,after:structuredClone(row)});return new Response(JSON.stringify({data:{id:P1}}));
 }},
 readDispatchTarget:({command,digest})=>({verified:true,digest,tenant,target:command.target,predecessor:command.predecessor,providerId:P1,familyId:P2,standalone:true,priceBasis:'excluding_tax'}),
 readInspectionTarget:({command,digest,eventId})=>events.has(eventId)?{verified:true,digest,eventId,tenant,target:command.target,providerId:P1}:null,
 verifyObservation:({command,digest,eventId,target:binding,raw})=>{const event=events.get(eventId);if(!event||hash(event.after)!==hash(raw.data)||event.prior!==command.predecessor||raw.data.id!==binding.providerId||raw.data.prices.price_excluding_tax!=='12.50')return null;return {complete:true,eventId,digest,predecessor:event.prior,revision:raw.data.version,target:command.target,values:{retail:'12.50'}}}
 }})});
 const input={mode:'execute',requestId:a,batchId:null,originalRequestId:null},routeContext={session,request:requestContext,token:login.token,resolveTool:()=> 'products'};
 const call=()=>route.run({...routeContext,input});
 assert.equal((await route.run({...routeContext,input:{...input,values:{retail:'0.01'}}})).state,'undisclosed');
 assert.equal((await route.run({...routeContext,resolveTool:()=> 'scanner',input})).state,'undisclosed');
 assert.equal(sends,0);
 allowPrice=false;assert.equal((await call()).state,'undisclosed');assert.equal(sends,0);assert.equal((await f.counts()).commands,0);
 allowPrice=true;const result=await call();assert.equal(result.state,'verified',JSON.stringify(result));assert.equal(sends,1);assert.equal(gets,1);
 const durable=(await f.pool.query('SELECT * FROM '+f.schema+'.commands WHERE key=$1',[a])).rows[0];assert.equal(durable.state,'verified');assert.notEqual(durable.digest,hash(d.execution));assert.equal(durable.acknowledgement.executionDigest,hash(d.execution));assert.equal(durable.acknowledgement.providerId,P1);
 assert.equal((await call()).state,'verified');assert.equal(sends,1);assert.equal(gets,1);admitted=false;assert.equal((await call()).state,'undisclosed');assert.equal(sends,1);assert.equal(pins,1);assert.equal(loads,1);
}));
