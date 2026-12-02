import test from 'node:test';
import assert from 'node:assert/strict';
import * as security from '../.journal-security-source/tests/fixtures/hc-secure-s25h-contract.mjs';
import {deriveCatalogIntentM12} from '../services/lightspeed/productCatalogAdapterM12.js';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';
import {withRemoteM7Pg} from './fixtures/coreRemoteM7Pg.mjs';
const now=2000000;
const live={active:true,revoked:false,startsAt:0,expiresAt:now+100000};
const tenant='catalog-fixture',actor={id:'employee-a',realm:'employee',tenant};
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
 const makeState=()=>({evidenceRef:'ev1',policyVersion:epoch,employee:{realm:'employee',id:'employee-a',tenant,active:true},session:{...live,id:'s1',actorId:'employee-a',tenant,deviceId:'d1',locked:false,method:'timeclock-pin',offsiteAllowed:false},device:{...live,id:'d1',tenant,kind:'personal',actorId:'employee-a'},site:{...live,id:'site1',tenant,deviceId:'d1',sessionId:'s1',verified:true,networkClass:'trusted-store'},policy:{tenant,environment:'test',version:epoch,roles:[{id:'r',active:true,rules:all().map((e,i)=>({id:'r'+i,kind:'grant',effect:narrow(e),startsAt:0,expiresAt:live.expiresAt,revoked:false}))}],assignments:[{id:'a',actorId:'employee-a',roleId:'r',startsAt:0,expiresAt:live.expiresAt,revoked:false}],individual:[]},approval:{id:'review-fixture',scopeDigest:security.executionScopeDigest({actor:{realm:'employee',id:'employee-a',tenant,environment:'test',jobId:null,jobRevision:null,delegationId:null,audience:null},executionDigest:hash(req.execution),executionEffects:facts.executionEffects}),actorId:'employee-a',tenant,approved:true,revoked:false,reviewerAuthorized:true,reviewerId:'employee-reviewer',expiresAt:live.expiresAt},admittedScopes:all()});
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

import {createSharedCatalogWriter} from '../services/lightspeed/sharedCatalogWriter.mjs';
import {createSharedWriter} from '../services/lightspeed/sharedWriter.mjs';
const context=Object.freeze({});
const P1='a0000000-0000-4000-8000-000000000001',P2='a0000000-0000-4000-8000-000000000002';
function rig(f,inputs,{lose=false}={}){
 const originals=new Map(),states=new Map(),permissions=new Map(),byDigest=new Map(),ack=new Map(),events=new Map(),rows=new Map();
 let writes=0,gets=0;
 for(const {req,snapshot,providerId} of inputs){
  const e=evidence(snapshot),d=deriveCatalogIntentM12({tenant,actor,request:req,evidence:e});
  const approval={reference:'review-fixture',executionDigest:hash(d.execution),reviewerId:'employee-reviewer',expiresAt:2100000};
  originals.set(req.requestId,{request:structuredClone(req),evidence:structuredClone(e),approval,actor:structuredClone(actor)});
  states.set(req.requestId,providerId);const h=harness({...d,approval},d.facts);permissions.set(req.requestId,h);byDigest.set(approval.executionDigest,h);
  if(d.execution.predecessor!==null&&!rows.has(providerId))rows.set(providerId,{id:providerId,name:snapshot.products[0].values.name,sku:snapshot.products[0].values.sku,price_excluding_tax:Number(snapshot.products[0].values.retail??'0'),version:d.execution.predecessor});
 }
 const clock=()=>now;const adapter=createSharedCatalogWriter({m12:{tenant,resolveActor:ctx=>ctx===context?actor:null,readOriginal:({key})=>originals.get(key),readFresh:({key})=>originals.get(key).evidence,clock,authorizationOptions:{security,clock,readPolicyVersion:async()=> 'v1',decide:q=>byDigest.get(q.executionDigest)?.decide(q)},store:f.store},vendor:{enabled:true,connection:{domain:'fictional',token:'fixture',fetchImpl:async(url,o)=>{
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
 recordAcknowledgement:q=>{ack.set(q.eventId,{verified:true,digest:q.digest,eventId:q.eventId,tenant,target:q.command.target,providerId:q.providerId});return true},
 readInspectionTarget:({eventId})=>ack.get(eventId)??null,
 confirmInspection:()=>true,
 verifyObservation:({command,digest,eventId,target,raw})=>{
  const event=events.get(eventId);if(!event||event.id!==target.providerId||event.prior!==command.predecessor||hash(event.after)!==hash(raw.data))return null;
  const values={};for(const [field,expected] of Object.entries(command.values)){const actual=field==='retail'?raw.data.price_excluding_tax:raw.data[field];if(field==='retail'?Number(expected)!==actual:expected!==actual)return null;values[field]=expected}
  return {complete:true,eventId,digest,predecessor:event.prior,revision:raw.data.version,target:command.target,values};
 }
 }});
 const writer=createSharedWriter({enabled:true,adapters:{catalog:adapter},authorize:q=>q.context===context,readBatch:()=>({batchId:'batch-001',domain:'catalog',requestIds:inputs.map(x=>x.req.requestId)}),readRestoration:()=>({verified:true,domain:'catalog',requestId:'request-003',originalRequestId:'request-001',originalDigest:'a'.repeat(64),restorationDigest:'b'.repeat(64)})});
 return {writer,q:requestId=>({context,domain:'catalog',requestId}),counts:()=>({writes,gets}),rows,permissions};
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
