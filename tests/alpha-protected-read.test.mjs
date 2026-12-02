import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {createHcContinuousSessionSqlite} from '../.security-source/services/security/hcContinuousSessionSqlite.mjs';
import {createAlphaRuntime} from '../services/lightspeed/alphaRuntime.js';
import {bindInventoryAlphaEvidence} from '../.inventory-source/services/lightspeed/inventoryAlphaEvidenceBinding.js';
import {createAlphaProtectedReadHandler} from '../services/lightspeed/alphaReadComposition.js';
import {createHcInstoreSession} from '../.security-source/services/security/hcInstoreSession.mjs';
import {createHcInstoreProductAuthority} from '../.security-source/services/security/hcInstoreProductAuthority.mjs';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
import {createCatalogAlphaProductProjection} from '../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';
import {createInventoryAlphaProjection} from '../.inventory-source/services/lightspeed/inventoryAlphaProjection.js';
import {createCatalogAlphaProofIndex} from '../.catalog-source/services/lightspeed/catalogAlphaProofIndex.js';
import {createCatalogAlphaOnDemand} from '../.catalog-source/services/lightspeed/catalogAlphaOnDemand.js';
import {catalogEvidenceDigest} from '../.catalog-source/services/lightspeed/catalogAlphaAdmission.js';
import {createCatalogAlphaSource} from '../.catalog-source/services/lightspeed/catalogAlphaSource.js';
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const scope={tenant:'fixture',environment:'test',location:'outlet',sourceRef:'fixture',revision:'r1'};
const context={tenant:'fixture',environment:'test',site:'store',device:'terminal',audience:'tools',generation:'g1'};
const row={id:'REMOTE',name:'Kit',sku:'0003',product_codes:[{type:'UPC',code:'0001'}],private:'canary'};
const identifiers=[{kind:'UPC',value:'0001',verified:true,provenance:'fixture'},{kind:'SKU',value:'0003',verified:true,provenance:'fixture'}];
const verified=value=>({state:'VERIFIED',value});
async function fixture({inventory=false,onDemand=false,proofIndex=false,optimized=true,localEligibility=true,shortSession=false,continuous=false,durable=false,parallelInventory=false}={}){
 const records=new Map(),paths=[],counts={pin:0,identity:0,productPolicy:0,queryPolicy:0,inventoryPolicy:0,inventoryEvidence:0,inventoryObservation:0,detailProof:0,localCandidate:0,fence:0,eligibility:0,permissionLoad:0,activity:0,closedBindings:0};let active=true,allowed=true,fieldAllowed=true,queryAllowed=true,sourceAvailable=true,revokeAtFetch=false,policyAvailable=true,inventoryAllowed=true,inventoryState='VERIFIED',evidenceChanged=false,proofAvailable=true,inventoryTime=null,revokeOnDisclosure=false,expireOnDisclosure=false,offset=0,sessionOffset=0,eligibilityAt=Date.now(),identityUnavailable=false,policyRevision='policy-1',contextValid=true,logoutAtFetch=false,changeAtFetch=false,passive=false,tool='products',idleSetting=900000,employmentGeneration='employee-1',withdrawFirst=false,releaseFirst,firstEntered,firstTime=null,secondTime=null,inventoryReads=0;
 const entered=new Promise(r=>firstEntered=r),release=new Promise(r=>releaseFirst=r);
 const start=Date.now()-1000;
 const bundle=freeze({verified:true,scope,observedAt:new Date(start).toISOString(),expiresAt:new Date(start+60000).toISOString(),snapshot:{...scope,coverage:{TARGET:true,NAME:true,UPC:true,SKU:true},records:[{productId:'P',variantId:null,variantVerified:true,name:'Kit',active:true,identifiers}]},members:[{verified:true,productId:'P',variantId:null,providerId:'REMOTE',detail:onDemand||proofIndex?null:{format:'legacy',row,fields:{name:verified('Kit'),sku:{...verified('0003'),source:'legacy-sku'},identifiers:verified([{kind:'UPC',value:'0001'},{kind:'SKU',value:'0003',source:'legacy-sku'}])},references:{}}}]});
 const source=createCatalogAlphaSource({scope,readCurrentBundle:async()=>sourceAvailable?bundle:null,maxObservationAgeMs:60000,clock:()=>Date.now()+offset});
 const employee={id:'42',active:true,employeeNumber:null};
 // Synthetic dependencies only, actual owner session and authority implementations.
 const assigned=()=>({revision:policyRevision,tools:['products','scanner','count'],operations:['catalog.product.read','inventory.snapshot.read'],policy:{targets:['P'],fields:['productId','variantId','name','active','sku','identifiers','identifiers.kind','identifiers.value'],inventoryFields:['productId','variantId','outletId','quantity','unit','asOf']}});
 const db=durable?new DatabaseSync(':memory:'):null;
 const sql=durable?createHcContinuousSessionSqlite({db,tenant:scope.tenant,environment:'test',initialize:true,isCurrent:()=>!identityUnavailable}):null;
 if(sql)assert.equal(sql.publishState({employeeId:'42',expectedVersion:0,status:'ACTIVE',employmentGeneration,permissionSnapshot:assigned()}),true);
 const seenResolvers=new Set();
 const makeLookup=options=>{const lookup=createCatalogAlphaLookup(options);return {...lookup,getLookup:async s=>{const result=await lookup.getLookup(s);if(result)seenResolvers.add(result);return result}}};
 const session=createHcInstoreSession({enabled:true,identity:{verifyPin:async(id,pin)=>{counts.pin++;return id==='42'&&pin==='1234'?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'}},checkActive:async()=>{counts.identity++;return identityUnavailable?{status:'UNAVAILABLE'}:active?{status:'VERIFIED',employee}:{status:'INACTIVE'}}},verifyContext:async()=>contextValid?context:{...context,device:'other'},admitLogin:async()=>true,now:()=>Date.now()+sessionOffset,requestMaxMs:5000,...(shortSession?{idleMs:1000,absoluteMs:2000}:{}),...(sql?{continuousSession:{...sql.continuousSession,loadPermissions:q=>{counts.permissionLoad++;return sql.continuousSession.loadPermissions(q)}}}:continuous?{continuousSession:{loadPermissions:async()=>{counts.permissionLoad++;return {revision:policyRevision,tools:['products','scanner','count'],operations:['catalog.product.read','inventory.snapshot.read'],policy:{targets:['P'],fields:['productId','variantId','name','active','sku','identifiers','identifiers.kind','identifiers.value'],inventoryFields:['productId','variantId','outletId','quantity','unit','asOf']}}},readState:()=>identityUnavailable?null:{employeeId:'42',status:active?'ACTIVE':'INACTIVE',employmentGeneration,permissionRevision:policyRevision},readIdleMs:()=>idleSetting}}:optimized&&localEligibility?{readEligibility:()=>{counts.eligibility++;return identityUnavailable?null:{employeeId:'42',status:active?'ACTIVE':'INACTIVE',checkedAt:eligibilityAt}},eligibilityMaxAgeMs:10000}:{}),store:sql?{...sql.store,touch:(...args)=>{const ok=sql.store.touch(...args);if(ok)counts.activity++;return ok}}:{insert:async r=>{if(records.has(r.key))return false;records.set(r.key,structuredClone(r));return true},get:async k=>structuredClone(records.get(k)??null),touch:async(k,revision,now,idleUntil,lastActivityAt)=>{const r=records.get(k);if(!r||r.revoked||r.revision!==revision||now>=r.idleUntil||now>=r.expiresAt)return false;r.revision++;r.idleUntil=idleUntil;if(continuous){r.lastActivityAt=lastActivityAt;counts.activity++}return true},revoke:async k=>{const r=records.get(k);if(!r)return false;r.revoked=true;return true}}});
 const login=await session.login({}, {employeeId:'42',pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
 const inventoryRow={product_id:'REMOTE',outlets:[{id:'provider-outlet',current_inventory_level:'0.000'},{id:'OTHER',current_inventory_level:'99',private:'canary'}]};
 const asOf=new Date(start).toISOString(),expiresAt=new Date(start+60000).toISOString();
 const data=()=>({productId:'P',variantId:null,outletId:'outlet',quantity:inventoryState==='VERIFIED'?'0.000':null,unit:inventoryState==='VERIFIED'?'each':null,asOf:inventoryState==='VERIFIED'?asOf:null});
 const readInventoryObservation=async q=>{
  counts.inventoryObservation++;if(q.productId!=='P'||q.variantId!==null||q.providerId!=='REMOTE'||q.outletId!=='outlet')return null;
  // Fixture knows the admitted source row independently; capture only observation identity.
  inventoryTime=q.observedAt;const {revision,...base}=scope;let p=data(),observedRow=inventoryRow;
  if(parallelInventory){
   if(q.observedAt===firstTime){firstEntered();await release;if(withdrawFirst)return null;}
   else if(q.observedAt!==secondTime)return null;
   const quantity=q.observedAt===firstTime?'0.000':'7.000';
   p={...p,quantity};observedRow={...inventoryRow,outlets:[{id:'provider-outlet',current_inventory_level:quantity},inventoryRow.outlets[1]]};
  }
  return {verified:true,evidenceId:'inventory-fixture',sourceRevision:evidenceChanged?'changed':'stock-r1',scope,productId:'P',variantId:null,outletId:'outlet',providerId:'REMOTE',providerOutletId:'provider-outlet',observedAt:q.observedAt,raw:{status:'OBSERVED',kind:'inventory',scope:base,providerId:'REMOTE',observedAt:Date.parse(q.observedAt),data:observedRow},format:'outlets-v1',quantityState:inventoryState,outletCoverage:true,quantity:p.quantity,unit:p.unit,asOf:p.asOf,expiresAt};
 };
 const readInventoryEvidence=async()=>{counts.inventoryEvidence++;if(!inventoryTime)return null;return {verified:true,scope,projection:{revision:scope.revision,complete:inventoryState==='VERIFIED',observedAt:inventoryTime,data:evidenceChanged?{...data(),quantity:'99'}:data()}}};
 const detailReader=onDemand?createCatalogAlphaOnDemand({source,readDetailProof:async()=>{counts.detailProof++;return proofAvailable?{verified:true,scope,productId:'P',variantId:null,providerId:'REMOTE',evidenceId:'detail-proof-fixture',observedAt:asOf,expiresAt,rowDigest:catalogEvidenceDigest(row),format:'legacy',fields:{name:verified('Kit'),sku:{...verified('0003'),source:'legacy-sku'},identifiers:verified([{kind:'UPC',value:'0001'},{kind:'SKU',value:'0003',source:'legacy-sku'}])},references:{}}:null},maxRows:10,maxConcurrent:2,maxObservationAgeMs:60000}):source.readObservation;
 const indexed=proofIndex?createCatalogAlphaProofIndex({scope,source,invalidateSource:()=>{sourceAvailable=false},maxRows:10,maxConcurrent:2,maxObservationAgeMs:60000,clock:()=>Date.now()+offset}):null;
 if(indexed)assert.equal(await indexed.publish({verified:true,scope,evidenceId:'manifest-fixture',observedAt:asOf,expiresAt,proofs:[{verified:true,scope,productId:'P',variantId:null,providerId:'REMOTE',evidenceId:'detail-fixture',observedAt:asOf,expiresAt,rowDigest:catalogEvidenceDigest(row),format:'legacy',fields:{name:verified('Kit'),sku:{...verified('0003'),source:'legacy-sku'},identifiers:verified([{kind:'UPC',value:'0001'},{kind:'SKU',value:'0003',source:'legacy-sku'}])},references:{}}]}),true);
 const targetGrant=(q,revision=policyRevision,allow=allowed,field=fieldAllowed)=>({...q,revision,allowed:allow,restricted:false,fields:['productId','variantId','name','active','sku','identifiers','identifiers.kind',...(field?['identifiers.value']:[])],supplierIds:[],identifierKinds:['UPC','SKU']});
 const makeAuthority=({readInventoryEvidence:inventoryEvidence=readInventoryEvidence}={})=>createHcInstoreProductAuthority({enabled:true,session,requestBound:optimized,sessionPermissions:continuous,resolveTool:()=>tool,checkAuthorityFence:({decision})=>{counts.fence++;return !sourceAvailable||!policyAvailable?'UNAVAILABLE':decision.revision!==policyRevision?'DENIED':'CURRENT'},readQueryPolicy:async(q,p)=>{counts.queryPolicy++;const rev=continuous?p.revision:policyRevision,allow=allowed,field=fieldAllowed;return {grant:{...q,revision:rev,allowed:queryAllowed,restricted:false,visibility:'FULL_QUERY'},evaluateCandidate:x=>{counts.localCandidate++;return continuous?{...targetGrant(x,rev,allow,field),allowed:allow&&p.policy.targets.includes(x.target.id),fields:p.policy.fields}:targetGrant(x,rev,allow,field)}}},readScope:async()=>await source.readCurrent(scope)?{site:context.site,scope}:null,readGrant:async(q,p)=>{counts.productPolicy++;return policyAvailable?(continuous?{...targetGrant(q,p.revision),allowed:allowed&&p.policy.targets.includes(q.target.id),fields:p.policy.fields}:targetGrant(q)):null},readQueryGrant:async q=>{counts.queryPolicy++;return {...q,revision:'query-1',allowed:queryAllowed,restricted:false,visibility:'FULL_QUERY'}},...(inventory?{readInventoryScope:async()=>await source.readCurrent(scope)?{site:context.site,scope}:null,readInventoryGrant:async(q,p)=>{counts.inventoryPolicy++;return {...q,revision:continuous?p.revision:policyRevision,allowed:inventoryAllowed&&(!continuous||p.policy.targets.includes(q.target.id)),restricted:false,fields:continuous?p.policy.inventoryFields:['productId','variantId','outletId','quantity','unit','asOf']}},readInventoryEvidence:inventoryEvidence}:{})});
 const authority=makeAuthority();
 const composition={createCatalogAlphaLookup:makeLookup,createCatalogAlphaTargetMapping,readCurrent:source.readCurrent,readMapping:source.readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:detailReader},...(inventory?{inventoryProjection:{createInventoryAlphaProjection,readObservation:readInventoryObservation,maxObservationAgeMs:60000,maxEffectiveAgeMs:60000}}:{}),provider:{domain:'fictional',token:'fixture',...(parallelInventory?{clock:()=>Date.parse(inventoryReads===1?firstTime:secondTime)}:{}),fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');paths.push(url.split('.app')[1]);if(revokeAtFetch)active=false;if(logoutAtFetch)await session.logout({},login.token);if(changeAtFetch)policyRevision='policy-2';let result=url.includes('/inventory/')?inventoryRow:row;
 if(parallelInventory&&url.includes('/inventory/')){
  inventoryReads++;if(inventoryReads===1)firstTime=new Date(start+100).toISOString();else if(inventoryReads===2){secondTime=new Date(start+200).toISOString();result={...inventoryRow,outlets:[{id:'provider-outlet',current_inventory_level:'7.000'},inventoryRow.outlets[1]]}}else throw Error('Unexpected inventory request');
 }
 return new Response(JSON.stringify({data:result}),{status:200})}}};
 // Token supplied by a server-side synthetic harness, not a browser exchange.
 const guardedAuthority=indexed?{bindRequest(req,token){const bound=authority.bindRequest(req,token);return {...bound,authorize:async(r,q)=>{const a=await bound.authorize(r,q);if(a&&q.phase==='disclose'&&q.operation==='product.read'){if(revokeOnDisclosure)indexed.revoke();if(expireOnDisclosure)offset=120000;}return a}}}}:authority;
 const requestInventory=continuous&&inventory?{bindEvidence:()=>{const b=bindInventoryAlphaEvidence({readCurrentObservation:readInventoryObservation,maxObservationAgeMs:60000,maxEffectiveAgeMs:60000});return {...b,close:()=>{counts.closedBindings++;b.close()}}},createAuthority:q=>makeAuthority(q)}:undefined;
 const runtimeOptions={...(requestInventory?{requestInventory}:{authority:guardedAuthority}),readSessionToken:async()=>login.token,composition,...(indexed?{catalogProofIndex:indexed}:{}),...(continuous?{classifyActivity:()=>!passive}:{})};
 const handler=createAlphaProtectedReadHandler({enabled:true,...runtimeOptions});
 async function invoke(path,h=handler){let status,headers,body;await h({method:'GET',url:'/api/hc/v1'+path},{writeHead(s,x){status=s;headers=x},end(x){body=JSON.parse(x)}});return {status,headers,body}}
 return {handler,invoke,paths,counts,runtimeOptions,entered,releaseFirst:()=>releaseFirst(),withdrawFirst:()=>withdrawFirst=true,sql,db,assigned,seenResolvers,sessionNow:()=>Date.now()+sessionOffset,passive:x=>passive=x,tool:x=>tool=x,idle:x=>idleSetting=x,generation:x=>employmentGeneration=x,transient:x=>identityUnavailable=x,refreshEligibility:()=>{eligibilityAt=Date.now()+sessionOffset},advanceSession:ms=>sessionOffset+=ms,wrongContext:()=>contextValid=false,logoutAtFetch:()=>logoutAtFetch=true,changeAtFetch:()=>changeAtFetch=true,revokeOnDisclosure:()=>revokeOnDisclosure=true,expireOnDisclosure:()=>expireOnDisclosure=true,session,login,authority,composition,denyInventory:()=>inventoryAllowed=false,unknownInventory:()=>inventoryState='UNKNOWN',changeEvidence:()=>evidenceChanged=true,loseProof:()=>proofAvailable=false,deny:()=>allowed=false,denyField:()=>fieldAllowed=false,denyQuery:()=>queryAllowed=false,losePolicy:()=>policyAvailable=false,loseSource:()=>sourceAvailable=false,revokeAtFetch:()=>revokeAtFetch=true,logout:()=>session.logout({},login.token)};
}
test('actual Security session, request authority and Catalog source through Core product and typed queries',async()=>{
 const s=await fixture();
 for(const [path,status] of [['/catalog/lookup?kind=UPC&value=0001','EXACT_UNIQUE']]){const r=await s.invoke(path);assert.equal(r.status,200);assert.equal(r.body.data.status,status)}
 for(const path of ['/catalog/search?q=Kit','/catalog/selection?productId=P&variantId=','/catalog/lookup?kind=UPC&value=absent'])assert.equal((await s.invoke(path)).status,200);
 const p=await s.invoke('/products/P?variantId=');assert.equal(p.status,200);assert.equal(p.body.data.sku,'0003');assert.equal(p.body.data.variantId,null);assert.equal(p.body.complete,false);assert.doesNotMatch(JSON.stringify(p.body),/canary|REMOTE|sourceRef|employee/);assert.deepEqual(s.paths,['/api/2.0/products/REMOTE']);
});
test('protected runtime distinguishes session required, permission denial and unavailable dependencies',async()=>{
 for(const [change,status,code,requests] of [['logout',401,'SESSION_REQUIRED',0],['deny',403,'FORBIDDEN',0],['denyField',403,'FORBIDDEN',1],['losePolicy',503,'READ_UNAVAILABLE',0],['loseSource',503,'READ_UNAVAILABLE',0],['revokeAtFetch',401,'SESSION_REQUIRED',1]]){
  const s=await fixture();await s[change]();const r=await s.invoke('/products/P?variantId=');assert.equal(r.status,status,change);assert.equal(r.body.error.code,code);assert.equal(r.body.data,undefined);assert.equal(s.paths.length,requests);assert.equal(r.headers['Cache-Control'],'no-store');
 }
});
test('query whole-result restrictions and held/unsupported routes fail closed',async()=>{
 const s=await fixture();s.denyQuery();assert.equal((await s.invoke('/catalog/lookup?kind=UPC&value=absent')).status,403);
 for(const path of ['/catalog/lookup?value=0001','/configuration/account'])assert.equal((await s.invoke(path)).status,403);assert.equal((await s.invoke('/inventory/products/P?variantId=')).status,503);assert.deepEqual(s.paths,[]);
});
test('disabled runtime and production construction fail closed; no injected authority override',async()=>{
 const s=await fixture();assert.equal((await s.invoke('/products/P?variantId=',createAlphaProtectedReadHandler())).status,503);
 assert.throws(()=>createAlphaProtectedReadHandler({environment:'production'}));
 assert.throws(()=>createAlphaProtectedReadHandler({enabled:true,authority:s.authority,readSessionToken:()=>s.login.token,composition:{...s.composition,authorize:()=>true}}));
});
test('native loopback protected Core route, no write route',async()=>{
 const s=await fixture(),server=createServer(s.handler);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 try{const url='http://127.0.0.1:'+server.address().port+'/api/hc/v1/products/P?variantId=';const r=await fetch(url);assert.equal(r.status,200);assert.equal((await r.json()).data.productId,'P');assert.equal((await fetch(url,{method:'POST'})).status,405)}finally{await new Promise(resolve=>server.close(resolve))}
});

test('F02 protected native HTTP inventory with actual owner projection, separate authority and zero/unknown',async()=>{
 const s=await fixture({inventory:true}),server=createServer(s.handler);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 try{
  const url='http://127.0.0.1:'+server.address().port+'/api/hc/v1/inventory/products/P?variantId=';
  let r=await fetch(url),b=await r.json();assert.equal(r.status,200);assert.equal(b.data.quantity,'0.000');assert.equal(b.data.outletId,'outlet');assert.equal(b.complete,true);assert.doesNotMatch(JSON.stringify(b),/OTHER|canary|REMOTE|provider-outlet/);
  s.unknownInventory();r=await fetch(url);b=await r.json();assert.equal(r.status,200);assert.equal(b.complete,false);assert.equal(b.data.quantity,null);assert.equal(b.data.asOf,null);assert.deepEqual(s.paths,['/api/2026-04/inventory/REMOTE','/api/2026-04/inventory/REMOTE']);
 }finally{await new Promise(resolve=>server.close(resolve))}
});
test('F02 inventory missing adapter, denied grant, revoked employee and changed evidence fail closed',async()=>{
 const path='/inventory/products/P?variantId=';
 for(const [change,status,requests] of [['denyInventory',403,0],['revokeAtFetch',401,1],['changeEvidence',403,1]]){
  const s=await fixture({inventory:true});s[change]();const r=await s.invoke(path);assert.equal(r.status,status,change);assert.equal(r.body.data,undefined);assert.equal(s.paths.length,requests);
 }
 const s=await fixture({inventory:true});const {inventoryProjection,...composition}=s.composition;
 const h=createAlphaProtectedReadHandler({enabled:true,authority:s.authority,readSessionToken:()=>s.login.token,composition});
 assert.equal((await s.invoke(path,h)).status,503);assert.deepEqual(s.paths,[]);
});
test('F03 actual on-demand source reader admits exact product with one provider GET and no collection traversal',async()=>{
 const s=await fixture({onDemand:true});const p=await s.invoke('/products/P?variantId=');assert.equal(p.status,200);assert.equal(p.body.data.sku,'0003');assert.deepEqual(s.paths,['/api/2.0/products/REMOTE']);assert.ok(s.counts.detailProof>=2);
 s.loseProof();assert.equal((await s.invoke('/products/P?variantId=')).status,503);assert.equal(s.paths.length,2);
});
test('F01 repeated workload: one scoped policy decision and zero or one remote identity refresh per request',async t=>{
 for(const localEligibility of [false,true]){
  const s=await fixture({inventory:true,localEligibility});
  for(const [kind,path] of [['scan','/catalog/lookup?kind=UPC&value=0001'],['product','/products/P?variantId='],['inventory','/inventory/products/P?variantId=']]){
   const before={...s.counts},providers=s.paths.length,start=performance.now();
   for(let i=0;i<10;i++)assert.equal((await s.invoke(path)).status,200);
   const delta=Object.fromEntries(Object.keys(before).map(k=>[k,s.counts[k]-before[k]]));delta.provider=s.paths.length-providers;
   t.diagnostic('F01_OPTIMIZED '+JSON.stringify({mode:localEligibility?'current-local-eligibility':'remote-refresh',kind,requests:10,...delta,elapsedMs:Number((performance.now()-start).toFixed(3))}));
   assert.equal(delta.pin,0);assert.equal(delta.identity,localEligibility?0:10);assert.equal(delta.productPolicy+delta.queryPolicy+delta.inventoryPolicy,10);assert.equal(delta.provider,kind==='scan'?0:10);assert.equal(delta.localCandidate,kind==='scan'?10:0);
  }
  assert.equal(s.counts.pin,1);
 }
});
test('F01 transient recovery, confirmed inactive, expiry, wrong trusted device and policy/logout changes through Core',async()=>{
 const path='/products/P?variantId=';
 for(const localEligibility of [false,true]){
  const s=await fixture({localEligibility});s.transient(true);assert.equal((await s.invoke(path)).status,503);assert.equal(s.paths.length,0);
  s.transient(false);assert.equal((await s.invoke(path)).status,200);assert.equal(s.counts.pin,1);
 }
 for(const [change,status] of [['logoutAtFetch',401],['changeAtFetch',403],['wrongContext',401]]){
  const s=await fixture();s[change]();const r=await s.invoke(path);assert.equal(r.status,status,change);assert.equal(r.body.data,undefined);
 }
 const s=await fixture({shortSession:true});s.advanceSession(3000);assert.equal((await s.invoke(path)).status,401);assert.equal(s.paths.length,0);
 const stale=await fixture();stale.advanceSession(11000);assert.equal((await stale.invoke(path)).status,503);stale.refreshEligibility();assert.equal((await stale.invoke(path)).status,200);assert.equal(stale.counts.identity,0);
 const inactive=await fixture();inactive.revokeAtFetch();assert.equal((await inactive.invoke(path)).status,401);assert.equal((await inactive.invoke(path)).status,401);
});

test('F03 shared owner proof index, fresh request guard and final disclosure currentness',async()=>{
 const s=await fixture({proofIndex:true});
 for(let i=0;i<3;i++){const r=await s.invoke('/products/P?variantId=');assert.equal(r.status,200);assert.equal(r.body.data.sku,'0003');}
 assert.equal(s.paths.length,3);assert.ok(s.paths.every(p=>p==='/api/2.0/products/REMOTE'));assert.equal(s.counts.pin,1);
 // A different request may use the same immutable index without sharing authority.
 assert.equal((await s.invoke('/catalog/lookup?kind=UPC&value=0001')).status,200);assert.equal(s.paths.length,3);
 for(const change of ['revokeOnDisclosure','expireOnDisclosure']){
  const f=await fixture({proofIndex:true});f[change]();const r=await f.invoke('/products/P?variantId=');assert.equal(r.status,503,change);assert.equal(r.body.error.code,'READ_UNAVAILABLE');assert.equal(r.body.data,undefined);assert.equal(f.paths.length,1);
 }
});

test('F01 continuous shared login: mixed scans/product/inventory across tools, one permission load and activity-only touch',async t=>{
 const s=await fixture({continuous:true,inventory:true,proofIndex:true});
 const start=performance.now();
 for(let n=0;n<10;n++){
  for(const [tool,path] of [['scanner','/catalog/lookup?kind=UPC&value=0001'],['products','/products/P?variantId='],['count','/inventory/products/P?variantId=']]){
   s.tool(tool);const r=await s.invoke(path);assert.equal(r.status,200,tool);
  }
 }
 const c=s.counts;assert.equal(c.pin,1);assert.equal(c.permissionLoad,1);assert.equal(c.identity,0);assert.equal(c.queryPolicy+c.productPolicy+c.inventoryPolicy,30);assert.equal(c.activity,30);assert.equal(c.closedBindings,30);assert.equal(s.paths.length,20);
 t.diagnostic('F01_CONTINUOUS '+JSON.stringify({requests:30,...c,provider:s.paths.length,elapsedMs:+(performance.now()-start).toFixed(3)}));
 s.passive(true);assert.equal((await s.invoke('/products/P?variantId=')).status,200);assert.equal(c.activity,30);
 s.passive(false);s.tool('unassigned');assert.equal((await s.invoke('/products/P?variantId=')).status,403);assert.equal(c.activity,30);
 s.tool('products');s.transient(true);assert.equal((await s.invoke('/products/P?variantId=')).status,503);s.transient(false);assert.equal((await s.invoke('/products/P?variantId=')).status,200);assert.equal(c.permissionLoad,1);assert.equal(c.activity,31);
 s.generation('employee-2');assert.equal((await s.invoke('/products/P?variantId=')).status,401);assert.equal(c.activity,31);
});
test('F01 activity occurs only after final Catalog evidence guard; idle setting and central policy invalidation',async()=>{
 const p='/products/P?variantId=';
 const s=await fixture({continuous:true,proofIndex:true});s.revokeOnDisclosure();assert.equal((await s.invoke(p)).status,503);assert.equal(s.counts.activity,0);
 const d=await fixture({continuous:true});d.idle(1000);d.advanceSession(1200);assert.equal((await d.invoke(p)).status,401);assert.equal(d.counts.activity,0);
 const c=await fixture({continuous:true});c.changeAtFetch();assert.equal((await c.invoke(p)).status,401);assert.equal(c.counts.activity,0);assert.equal(c.counts.permissionLoad,1);
});
test('F05 isolated Alpha runtime disabled by default; explicit narrow GET scope and no fallback',async()=>{
 const s=await fixture({continuous:true,inventory:true,proofIndex:true});
 assert.equal((await s.invoke('/products/P?variantId=',createAlphaRuntime())).status,503);assert.throws(()=>createAlphaRuntime({environment:'production'}));assert.throws(()=>createAlphaRuntime({enabled:true}));
 const h=createAlphaRuntime({enabled:true,protectedReads:s.runtimeOptions});
 assert.equal((await s.invoke('/products/P?variantId=',h)).status,200);
 for(const p of ['/configuration/account','/customers/C','/purchase-orders/0001'])assert.equal((await s.invoke(p,h)).status,404);
 assert.equal(s.paths.length,1);assert.equal(s.counts.pin,1);assert.equal(s.counts.activity,1);
});

test('F01/F03 SQLite session store and shared immutable resolver: 300 mixed cross-tool requests, atomic setting expiry and no revival',async t=>{
 const s=await fixture({continuous:true,inventory:true,proofIndex:true,durable:true});
 try{
  const started=performance.now();
  for(let n=0;n<100;n++){
   for(const [tool,path] of [['scanner','/catalog/lookup?kind=UPC&value=0001'],['products','/products/P?variantId='],['count','/inventory/products/P?variantId=']]){
    s.tool(tool);assert.equal((await s.invoke(path)).status,200,tool);
   }
  }
  const c=s.counts;assert.equal(c.pin,1);assert.equal(c.permissionLoad,1);assert.equal(c.identity,0);assert.equal(c.productPolicy+c.queryPolicy+c.inventoryPolicy,300);assert.equal(c.activity,300);assert.equal(c.closedBindings,300);assert.equal(s.paths.length,200);assert.equal(s.seenResolvers.size,1);
  t.diagnostic('F01_DURABLE_F03 '+JSON.stringify({requests:300,...c,provider:s.paths.length,resolverInstances:s.seenResolvers.size,elapsedMs:+(performance.now()-started).toFixed(3)}));
  s.passive(true);assert.equal((await s.invoke('/products/P?variantId=')).status,200);assert.equal(c.activity,300);
  s.advanceSession(60000);assert.equal(s.sql.setIdleMs({expectedVersion:0,idleMs:30000,now:s.sessionNow()}),true);assert.equal(s.sql.setIdleMs({expectedVersion:1,idleMs:900000,now:s.sessionNow()}),true);
  assert.equal((await s.invoke('/products/P?variantId=')).status,401);assert.equal(c.activity,300);assert.equal(c.pin,1);assert.equal(c.permissionLoad,1);
 }finally{s.db.close()}
});

test('F02 simultaneous exact-target HTTP observations remain request-local and final evidence withdrawal fails closed',async()=>{
 for(const withdraw of [false,true]){
  const s=await fixture({continuous:true,inventory:true,proofIndex:true,parallelInventory:true});
  s.tool('count');s.passive(true);
  const server=createServer(s.handler);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const url='http://127.0.0.1:'+server.address().port+'/api/hc/v1/inventory/products/P?variantId=';
  let first;
  try{
   first=fetch(url);await Promise.race([s.entered,new Promise((_,reject)=>setTimeout(()=>reject(Error('first evidence did not enter')),1000))]);
   const second=await fetch(url),b=await second.json();assert.equal(second.status,200);assert.equal(b.data.quantity,'7.000');
   if(withdraw)s.withdrawFirst();s.releaseFirst();
   const a=await first,body=await a.json();assert.equal(a.status,withdraw?503:200);
   if(!withdraw){assert.equal(body.data.quantity,'0.000');assert.notEqual(body.observedAt,b.observedAt)}else assert.equal(body.data,undefined);
   assert.equal(s.counts.pin,1);assert.equal(s.counts.permissionLoad,1);assert.equal(s.counts.identity,0);assert.equal(s.counts.inventoryPolicy,2);assert.equal(s.counts.closedBindings,2);assert.equal(s.paths.length,2);
  }finally{s.releaseFirst();await first?.catch(()=>{});await new Promise(resolve=>server.close(resolve))}
 }
});
