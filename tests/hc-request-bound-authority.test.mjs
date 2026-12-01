import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:https';
import {X509Certificate,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createHcContinuousSessionSqlite} from '../services/security/hcContinuousSessionSqlite.mjs';
import {createHcSecureIdentityProvider} from '../timeclock/hcSecureIdentity.js';
import {createHcSecureIdentityHttp} from '../timeclock/hcSecureIdentityHttp.js';
import {createHcInstoreTimeclockClient} from '../services/security/hcInstoreTimeclockClient.mjs';
import {createHcInstoreSession} from '../services/security/hcInstoreSession.mjs';
import {createHcInstoreProductAuthority} from '../services/security/hcInstoreProductAuthority.mjs';
import {createCatalogAlphaSource} from '../.catalog-source/services/lightspeed/catalogAlphaSource.js';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
import {createCatalogAlphaProductProjection} from '../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';
import {createInventoryAlphaProjection} from '../.inventory-source/services/lightspeed/inventoryAlphaProjection.js';
const actor='42',ctx={tenant:'fictional',environment:'test',site:'shop',device:'desk',audience:'tools',generation:'g1'};
const scope={tenant:'fictional',environment:'test',location:'O',sourceRef:'fixture',revision:'r1'};
const {revision,...base}=scope;
const input={id:'P',variantId:null};
const iso=t=>new Date(t).toISOString(),clone=structuredClone;
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
function store(){const rows=new Map();return {insert:r=>{if(rows.has(r.key))return false;rows.set(r.key,clone(r));return true},get:k=>rows.has(k)?clone(rows.get(k)):null,touch:(k,v,t,idle)=>{const r=rows.get(k);if(!r||r.revoked||r.revision!==v||t>=r.idleUntil||t>=r.expiresAt)return false;r.revision++;r.idleUntil=Math.max(idle,r.idleUntil);return true},revoke:k=>{const r=rows.get(k);if(!r)return false;r.revoked=true;r.revision++;return true}}}
async function listener(){
 const dir=mkdtempSync(join(tmpdir(),'hc-f01-tls-'));let server;
 try{
  const ssl=(...a)=>execFileSync('openssl',a,{cwd:dir,stdio:'ignore'});
  ssl('req','-x509','-newkey','rsa:2048','-nodes','-keyout','ca.key','-out','ca.crt','-days','1','-subj','/CN=Test CA');
  for(const n of ['server','client']){ssl('req','-newkey','rsa:2048','-nodes','-keyout',n+'.key','-out',n+'.csr','-subj','/CN='+n);writeFileSync(join(dir,n+'.ext'),n==='server'?'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n':'extendedKeyUsage=clientAuth\n');ssl('x509','-req','-in',n+'.csr','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial','-out',n+'.crt','-days','1','-extfile',n+'.ext');}
  const read=n=>readFileSync(join(dir,n)),ca=read('ca.crt'),cert=read('client.crt'),key=read('client.key');
  const fingerprint=new X509Certificate(cert).fingerprint256,credential='fixture-identity-service-only-0000001',audience='fixture';
  let mode='active';const calls={pin:0,active:0};
  const provider=createHcSecureIdentityProvider({environment:{HC_SECURE_IDENTITY_ENABLED:'true',HC_SECURE_IDENTITY_EMPLOYEE_ID:actor,HC_SECURE_IDENTITY_SERVICE_SECRET:credential,HC_SECURE_IDENTITY_THROTTLE_SECRET:'fixture-identity-throttle-only-000001',HC_SECURE_IDENTITY_AUDIENCE:audience},pinHash:p=>'fixture:'+p,verifyTransport:({transport})=>transport.authorized&&transport.fingerprint===fingerprint,pool:{async query(q){if(q.text.startsWith('INSERT'))return {rowCount:1,rows:[{admitted:mode!=='throttle'}]};if(mode==='db')throw Error('fixture DB unavailable');return q.values[0]===actor&&(q.values.length===1||q.values[1]==='fixture:1234')?{rowCount:1,rows:[{id:actor,active:true}]}:{rowCount:0,rows:[]}}}});
  const handle=createHcSecureIdentityHttp({enabled:true,provider,peerFingerprint:fingerprint});
  server=createServer({key:read('server.key'),cert:read('server.crt'),ca,requestCert:true,rejectUnauthorized:true},async(req,res)=>{const isPin=req.url.endsWith('/verify-pin');calls[isPin?'pin':'active']++;if(mode==='inactive-contract'&&!isPin){ // Proposed future authenticated response fixture, not current owner provider.
    for await(const _ of req){};res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({employee:{id:actor,active:false,employeeNumber:null}}));return;
   }await handle(req,res)});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const identity=createHcInstoreTimeclockClient({enabled:true,origin:'https://127.0.0.1:'+server.address().port,ca,cert,key,credential,audience});
  return {identity,calls,mode:x=>mode=x,close:async()=>{await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true})}};
 }catch(e){if(server?.listening)await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});throw e;}
}
function domainFixture(session,clock,continuous=false){
 const start=clock(),observedAt=iso(start),asOf=iso(start-1000),expiresAt=iso(start+30000),row={id:'REMOTE',name:'Kit',sku:'0003',product_codes:[{type:'UPC',code:'0001'}]};
 const ids=[{kind:'UPC',value:'0001'},{kind:'SKU',value:'0003',source:'legacy-sku'}];
 const verified=value=>({state:'VERIFIED',value});
 const bundle=freeze({verified:true,scope,observedAt,expiresAt,snapshot:{...scope,coverage:{TARGET:true,UPC:true,NAME:true,SKU:true},records:[{productId:'P',variantId:null,variantVerified:true,name:'Kit',active:true,identifiers:ids.map(x=>({...x,verified:true,provenance:'fixture'}))}]},members:[{verified:true,productId:'P',variantId:null,providerId:'REMOTE',detail:{format:'legacy',row,fields:{name:verified('Kit'),sku:{...verified('0003'),source:'legacy-sku'},identifiers:verified(ids)},references:{}}}]});
 let sourceNow=bundle,policy='p1',allow=true,fields=['productId','variantId','name','active','sku','identifiers','identifiers.kind','identifiers.value'];
 const counts={policy:0,scope:0,candidates:0,fence:0,provider:0,evidence:0};
 const source=createCatalogAlphaSource({scope:base,readCurrentBundle:async()=>sourceNow,maxObservationAgeMs:30000,clock});
 const stockRaw={status:'OBSERVED',kind:'inventory',scope:base,providerId:'REMOTE',observedAt:start,data:{product_id:'REMOTE',outlets:[{id:'REMOTE-O',current_inventory_level:'0'}]}};
 const stockProjection={revision,complete:true,observedAt,data:{productId:'P',variantId:null,outletId:'O',quantity:'0',unit:'each',asOf}};
 const stockEvidence={verified:true,evidenceId:'stock-proof',sourceRevision:'stock-r1',scope,productId:'P',variantId:null,outletId:'O',providerId:'REMOTE',providerOutletId:'REMOTE-O',observedAt,raw:stockRaw,expiresAt,format:'outlets-v1',quantityState:'VERIFIED',outletCoverage:true,quantity:'0',unit:'each',asOf};
 let evidence=stockEvidence;
 const targetGrant=(q,rev=policy,permitted=fields,allowed=allow)=>({...q,revision:rev,allowed,restricted:false,fields:permitted,supplierIds:[],identifierKinds:['UPC','SKU']});
 const readScope=async()=>{counts.scope++;return sourceNow&&{site:ctx.site,scope}};
 const authority=createHcInstoreProductAuthority({enabled:true,session,requestBound:true,...(continuous?{sessionPermissions:true,resolveTool:r=>r.fixtureTool}:{}),readScope,readGrant:async (q,p)=>{counts.policy++;return continuous?targetGrant(q,p.revision,p.policy.fields,p.policy.allowed):targetGrant(q)},readQueryPolicy:async (q,p)=>{counts.policy++;const rev=continuous?p.revision:policy,permitted=continuous?p.policy.fields:[...fields],allowed=continuous?p.policy.allowed:allow;return {grant:{...q,revision:rev,allowed,restricted:false,visibility:'FULL_QUERY'},evaluateCandidate:t=>{counts.candidates++;return targetGrant(t,rev,permitted,allowed)}}},readInventoryScope:readScope,readInventoryGrant:async (q,p)=>{counts.policy++;return {...q,revision:continuous?p.revision:policy,allowed:continuous?p.policy.allowed:allow,restricted:false,fields:continuous?p.policy.inventoryFields:['productId','variantId','outletId','quantity','unit','asOf']}},readInventoryEvidence:async()=>{counts.evidence++;return evidence&&{verified:true,scope,projection:stockProjection}},checkAuthorityFence:({decision})=>{counts.fence++;return !sourceNow||clock()>=Date.parse(expiresAt)?'UNAVAILABLE':decision.revision!==policy||!allow?'DENIED':'CURRENT'}});
 function bind(token,route,request={}){const q=route==='catalog.lookup'?{kind:'UPC',value:'0001'}:input;const a=authority.bindRequest(request,token);const call=(phase,previous=null,projection)=>a.authorize(request,{operation:route,input:q,phase,previous,...(projection?{projection}:{})});const lookup=createCatalogAlphaLookup({readCurrent:source.readCurrent,authorizeProjection:a.authorizeProjection}),mapping=createCatalogAlphaTargetMapping({getLookup:lookup.getLookup,readMapping:source.readMapping});const product=createCatalogAlphaProductProjection({mapTarget:mapping,readObservation:source.readObservation,authorizeProjection:a.authorizeProjection});const inventory=createInventoryAlphaProjection({mapTarget:mapping,readObservation:async()=>evidence,authorizeProjection:a.authorizeProjection,clock,maxObservationAgeMs:30000,maxEffectiveAgeMs:30000});
  async function prepare(){const first=await call('before');if(!first)return {first};let raw;
   if(route==='catalog.lookup'){const l=await lookup.getLookup(scope);raw=l.resolve({...q,...scope});}else{const m=await mapping({operation:route,canonicalId:q.id,variantId:q.variantId,authority:first});assert.equal(m.providerId,'REMOTE');assert.deepEqual(await call('provider',first),first);counts.provider++;raw=route==='product.read'?{status:'OBSERVED',kind:'product',scope:base,providerId:'REMOTE',observedAt:start,data:row}:stockRaw;}
   if(!await call('beforeAdmission',first))return {first,p:null};const args={operation:route,input:q,raw,authority:first};const p=await (route==='catalog.lookup'?lookup.admit(args):route==='product.read'?product(args):inventory(args));return {first,p};}
  async function finish(first,p){const {verified,...projection}=p;return call('disclose',first,projection)}
  return {a,call,prepare,finish};
 }
 return {bind,counts,changePolicy:()=>policy='p2',deny:()=>{allow=false;policy='p3'},restrictFields:()=>{fields=fields.filter(x=>x!=='active');policy='p4'},removeSource:()=>sourceNow=null,restoreSource:()=>sourceNow=bundle,removeEvidence:()=>evidence=null};
}

test('F01 request-bound authorization with real loopback Timeclock and actual Catalog/Inventory modules',async t=>{
 const tc=await listener();let now=Date.now(),localView=null;const clock=()=>now;
 const options={enabled:true,identity:tc.identity,store:store(),verifyContext:async()=>ctx,admitLogin:async()=>true,now:clock,requestMaxMs:5000,idleMs:60000,absoluteMs:120000};
 try{
  await t.test('legacy ambiguous active denial is unavailable, transient recovery preserves session, explicit inactive revokes',async()=>{
   const s=createHcInstoreSession(options),login=await s.login({}, {employeeId:actor,pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
   for(const mode of ['throttle','db']){tc.mode(mode);assert.equal((await s.beginRequest({},login.token)).status,'UNAVAILABLE');tc.mode('active');assert.equal((await s.beginRequest({},login.token)).status,'AUTHENTICATED');}
   tc.mode('inactive-contract');assert.equal((await s.beginRequest({},login.token)).status,'NOT_VERIFIED');tc.mode('active');assert.equal((await s.beginRequest({},login.token)).status,'NOT_VERIFIED');
  });
  await t.test('one remote active check and one policy read per request without local eligibility adapter',async()=>{
   const s=createHcInstoreSession({...options,store:store()}),l=await s.login({}, {employeeId:actor,pin:'1234'}),f=domainFixture(s,clock),before=tc.calls.active;
   for(const route of ['catalog.lookup','product.read','inventory.read']){const r=f.bind(l.token,route),{first,p}=await r.prepare();assert.ok(p);assert.deepEqual(await r.finish(first,p),first);}
   assert.equal(tc.calls.active-before,3);assert.equal(f.counts.policy,3);assert.equal(f.counts.provider,2);assert.equal(f.counts.candidates,1);
  });
  await t.test('60 routine requests reuse one explicitly refreshed local eligibility view',async()=>{
   const before={...tc.calls},s=createHcInstoreSession({...options,store:store(),readEligibility:()=>localView,eligibilityMaxAgeMs:10000});
   const l=await s.login({}, {employeeId:actor,pin:'1234'});assert.equal(l.status,'AUTHENTICATED');const refreshed=await tc.identity.checkActive(actor);assert.equal(refreshed.status,'VERIFIED');localView={employeeId:actor,status:'ACTIVE',checkedAt:now};
   const f=domainFixture(s,clock),started=performance.now();
   for(let n=0;n<20;n++)for(const route of ['catalog.lookup','product.read','inventory.read']){const r=f.bind(l.token,route),{first,p}=await r.prepare();assert.ok(p,route);assert.deepEqual(await r.finish(first,p),first);}
   const elapsed=performance.now()-started;
   assert.equal(tc.calls.pin-before.pin,1);assert.equal(tc.calls.active-before.active,1);assert.equal(f.counts.policy,60);assert.equal(f.counts.scope,60);assert.equal(f.counts.provider,40);assert.equal(f.counts.candidates,20);assert.equal(f.counts.evidence,40);
   t.diagnostic(JSON.stringify({requests:60,pin:1,activeRefresh:1,activeDuringRequests:0,operationPolicyReads:f.counts.policy,scopeReads:f.counts.scope,candidateLocalEvaluations:f.counts.candidates,localFences:f.counts.fence,simulatedProviderInvocations:f.counts.provider,independentInventoryEvidenceReads:f.counts.evidence,elapsedMs:+elapsed.toFixed(3)}));
   const r=f.bind(l.token,'inventory.read'),{first,p}=await r.prepare();assert.ok(p);f.changePolicy();assert.equal(await r.finish(first,p),null);assert.equal(r.a.getFailure(),'DENIED');
  });
  await t.test('local expiry, unavailable view, confirmed inactive and logout deny without extra remote calls',async()=>{
   const s=createHcInstoreSession({...options,store:store(),readEligibility:()=>localView,eligibilityMaxAgeMs:10000}),l=await s.login({}, {employeeId:actor,pin:'1234'});localView={employeeId:actor,status:'ACTIVE',checkedAt:now};const f=domainFixture(s,clock),before=tc.calls.active;
   let r=f.bind(l.token,'catalog.lookup'),{first,p}=await r.prepare();assert.ok(p);now+=5000;assert.equal(await r.finish(first,p),null);assert.equal(r.a.getFailure(),'UNAVAILABLE');
   now+=5000;assert.equal((await s.beginRequest({},l.token)).status,'UNAVAILABLE');localView={employeeId:actor,status:'ACTIVE',checkedAt:now};assert.equal((await s.beginRequest({},l.token)).status,'AUTHENTICATED');
   r=f.bind(l.token,'inventory.read');({first,p}=await r.prepare());assert.ok(p);localView={...localView,status:'INACTIVE'};assert.equal(await r.finish(first,p),null);localView={...localView,status:'ACTIVE'};assert.equal((await s.beginRequest({},l.token)).status,'NOT_VERIFIED');assert.equal(tc.calls.active,before);
   const fresh=await s.login({}, {employeeId:actor,pin:'1234'});r=f.bind(fresh.token,'product.read');({first,p}=await r.prepare());assert.ok(p);assert.equal((await s.logout({},fresh.token)).status,'LOGGED_OUT');assert.equal(await r.finish(first,p),null);
  });
  await t.test('absolute session expiry and missing request-bound dependencies fail closed',async()=>{
   const s=createHcInstoreSession({...options,store:store(),idleMs:1000,absoluteMs:2000,readEligibility:()=>localView,eligibilityMaxAgeMs:10000});localView={employeeId:actor,status:'ACTIVE',checkedAt:now};
   const l=await s.login({}, {employeeId:actor,pin:'1234'});now+=900;assert.equal((await s.beginRequest({},l.token)).status,'AUTHENTICATED');now+=900;const lease=await s.beginRequest({},l.token);assert.equal(lease.status,'AUTHENTICATED');now+=200;assert.equal(await lease.checkCurrent(),'NOT_VERIFIED');assert.equal((await s.beginRequest({},l.token)).status,'NOT_VERIFIED');
   const a=createHcInstoreProductAuthority({enabled:true,requestBound:true,session:s,readScope:async()=>{throw Error('not called')},readGrant:async()=>{throw Error('not called')}}),req={},bound=a.bindRequest(req,l.token);assert.equal(await bound.authorize(req,{operation:'product.read',input,phase:'before',previous:null}),null);assert.equal(bound.getFailure(),'UNAVAILABLE');
  });
  await t.test('scope, field and source fences deny, including restricted candidate; concurrent requests share session',async()=>{
   const s=createHcInstoreSession({...options,store:store(),readEligibility:()=>localView,eligibilityMaxAgeMs:10000}),l=await s.login({}, {employeeId:actor,pin:'1234'});localView={employeeId:actor,status:'ACTIVE',checkedAt:now};const f=domainFixture(s,clock);
   const results=await Promise.all(['catalog.lookup','product.read','inventory.read'].map(async route=>{const r=f.bind(l.token,route),{first,p}=await r.prepare();return p&&await r.finish(first,p)}));assert.ok(results.every(Boolean));
   let r=f.bind(l.token,'product.read'),{first,p}=await r.prepare();assert.ok(p);f.removeSource();assert.equal(await r.finish(first,p),null);f.restoreSource();r=f.bind(l.token,'inventory.read');({first,p}=await r.prepare());assert.ok(p);p.data.outletId='WRONG';assert.equal(await r.finish(first,p),null);f.restrictFields();r=f.bind(l.token,'catalog.lookup');assert.equal((await r.prepare()).p,null);f.deny();r=f.bind(l.token,'product.read');assert.equal((await r.prepare()).first,null);
  });
 }finally{await tc.close()}
});

const fixturePolicy=revision=>({revision,tools:['scanner','products','count'],operations:['catalog.product.read','inventory.snapshot.read'],policy:{allowed:true,fields:['productId','variantId','name','active','sku','identifiers','identifiers.kind','identifiers.value'],inventoryFields:['productId','variantId','outletId','quantity','unit','asOf']}});
test('F01 durable shared session, 300 mixed operations and central change fencing',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'hc-f01-durable-')),file=join(dir,'fixture.sqlite');let db1,db2,tc;
 try{
  tc=await listener();db1=new DatabaseSync(file);db2=new DatabaseSync(file);
  let current=true,now=Date.now(),loads=0,reads=0,gets=0,touches=0;const clock=()=>now;
  const make=(db,initialize=false)=>createHcContinuousSessionSqlite({db,tenant:ctx.tenant,environment:'test',isCurrent:()=>current,initialize});
  let a=make(db1,true),b=make(db2);const initial={employeeId:actor,expectedVersion:0,status:'ACTIVE',employmentGeneration:'e1',permissionSnapshot:fixturePolicy('p1')};assert.equal(a.publishState(initial),true);
  const service=adapter=>createHcInstoreSession({enabled:true,identity:tc.identity,store:{...adapter.store,get:k=>{gets++;return adapter.store.get(k)},touch:(...args)=>{touches++;return adapter.store.touch(...args)}},verifyContext:async()=>ctx,admitLogin:async()=>true,now:clock,requestMaxMs:5000,continuousSession:{...adapter.continuousSession,readState:q=>{reads++;return adapter.continuousSession.readState(q)},loadPermissions:q=>{loads++;return adapter.continuousSession.loadPermissions(q)}}});
  let s1=service(a),s2=service(b);const l=await s1.login({}, {employeeId:actor,pin:'1234'});assert.equal(l.status,'AUTHENTICATED');assert.equal(l.idleUntil,now+900000);
  const hash=createHash('sha256').update(l.token).digest('hex');assert.ok(a.store.get(hash));assert.equal(a.store.get(l.token),null);
  const f1=domainFixture(s1,clock,true),f2=domainFixture(s2,clock,true),started=performance.now();
  for(let n=0;n<100;n++)for(const [route,tool] of [['catalog.lookup','scanner'],['product.read','products'],['inventory.read','count']]){const r=(n%2?f1:f2).bind(l.token,route,{fixtureTool:tool}),{first,p}=await r.prepare();assert.ok(p,route);assert.deepEqual(await r.finish(first,p),first);assert.equal(await r.a.completeActivity(),true);}
  const elapsed=performance.now()-started;
  assert.deepEqual(tc.calls,{pin:1,active:0});assert.equal(loads,1);assert.equal(f1.counts.policy+f2.counts.policy,300);assert.equal(f1.counts.provider+f2.counts.provider,200);assert.equal(touches,300);
  t.diagnostic(JSON.stringify({requests:300,pin:tc.calls.pin,active:tc.calls.active,policyLoads:loads,localOperationEvaluations:f1.counts.policy+f2.counts.policy,localStateReads:reads,sessionGets:gets,activityTouches:touches,simulatedProviderInvocations:f1.counts.provider+f2.counts.provider,elapsedMs:+elapsed.toFixed(3)}));
  const before=a.store.get(hash);now+=1000;assert.equal((await s2.verify({},l.token)).status,'AUTHENTICATED');assert.deepEqual(a.store.get(hash),before);
  const leases=await Promise.all([s1.beginRequest({},l.token),s2.beginRequest({},l.token)]);assert.ok(leases.every(x=>x.status==='AUTHENTICATED'));assert.deepEqual(await Promise.all(leases.map(x=>x.completeActivity())),[true,true]);
  const stale=a.store.get(hash);now+=1000;assert.equal(await (await s2.beginRequest({},l.token)).completeActivity(),true);assert.equal(a.store.expireIfDue(hash,stale.revision,stale.idleUntil),false);assert.equal(a.store.get(hash).revoked,false);
  db1.close();db1=new DatabaseSync(file);a=make(db1);s1=service(a);assert.equal((await s1.verify({},l.token)).status,'AUTHENTICATED');assert.equal(loads,1);
  current=false;assert.equal((await s1.verify({},l.token)).status,'UNAVAILABLE');current=true;assert.equal((await s2.verify({},l.token)).status,'AUTHENTICATED');
  const l2=await s2.login({}, {employeeId:actor,pin:'1234'}),lease=await s1.beginRequest({},l.token);assert.equal(l2.status,'AUTHENTICATED');assert.equal(lease.status,'AUTHENTICATED');
  assert.equal(b.publishState({...initial,expectedVersion:1,permissionSnapshot:fixturePolicy('p2')}),true);assert.equal(await lease.checkCurrent(),'NOT_VERIFIED');assert.equal(await lease.completeActivity(),false);assert.equal((await s2.verify({},l2.token)).status,'NOT_VERIFIED');assert.equal(a.store.get(hash).revoked,true);
  assert.equal(a.publishState({...initial,expectedVersion:1,permissionSnapshot:fixturePolicy('p3')}),false);assert.equal(a.publishState({...initial,expectedVersion:2}),false);
  const l3=await s1.login({}, {employeeId:actor,pin:'1234'});assert.equal(l3.status,'AUTHENTICATED');now+=60000;assert.equal(b.setIdleMs({expectedVersion:0,idleMs:30000,now}),true);assert.equal(b.setIdleMs({expectedVersion:1,idleMs:900000,now}),true);assert.equal((await s1.verify({},l3.token)).status,'NOT_VERIFIED');
  const l4=await s1.login({}, {employeeId:actor,pin:'1234'});assert.equal(l4.status,'AUTHENTICATED');assert.equal(a.publishState({...initial,expectedVersion:2,employmentGeneration:'e2',status:'INACTIVE',permissionSnapshot:fixturePolicy('p2')}),true);assert.equal((await s2.verify({},l4.token)).status,'NOT_VERIFIED');assert.equal(a.publishState({...initial,expectedVersion:3,permissionSnapshot:fixturePolicy('p2')}),false);assert.equal(tc.calls.active,0);
 }finally{db1?.close();db2?.close();if(tc)await tc.close();rmSync(dir,{recursive:true,force:true});}
});

test('F01 employment generation change during PIN proof cannot establish a new session',async()=>{
 const db=new DatabaseSync(':memory:');try{
  const a=createHcContinuousSessionSqlite({db,tenant:ctx.tenant,environment:'test',isCurrent:()=>true,initialize:true});
  const initial={employeeId:actor,expectedVersion:0,status:'ACTIVE',employmentGeneration:'e1',permissionSnapshot:fixturePolicy('p1')};assert.equal(a.publishState(initial),true);
  let pins=0,loads=0;const service=createHcInstoreSession({enabled:true,identity:{verifyPin:async()=>{pins++;assert.equal(a.publishState({...initial,expectedVersion:1,employmentGeneration:'e2'}),true);return {status:'VERIFIED',employee:{id:actor,active:true,employeeNumber:null}}},checkActive:async()=>{throw Error('unexpected remote check')}},store:a.store,verifyContext:async()=>ctx,admitLogin:async()=>true,requestMaxMs:5000,continuousSession:{...a.continuousSession,loadPermissions:q=>{loads++;return a.continuousSession.loadPermissions(q)}}});
  assert.equal((await service.login({}, {employeeId:actor,pin:'1234'})).status,'UNAVAILABLE');assert.equal(pins,1);assert.equal(loads,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hc_session_rows').get().n,0);
 }finally{db.close()}
});
