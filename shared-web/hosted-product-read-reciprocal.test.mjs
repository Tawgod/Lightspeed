// Web reciprocal adaptation of Core tests/alpha-private-host.test.mjs @779c3cb5.
// Exact encrypted Timeclock fixture + hosted Security owner + Web process + Core protected HTTP.
// Fictional reviewed source only. No real credentials, employee, actual vendor, listener deployment or browser claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {startDevelopmentPinFixture} from '../.timeclock-source/timeclock/management/development-pin-fixture.mjs';
import pg from 'pg';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {createServer as createHttpsServer,request as httpsRequest} from 'node:https';
import {makeHostedDeviceTlsFixture} from './hosted-product-read-tls-fixture.mjs';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {createHcInstoreTimeclockClient} from '../.security-source/services/security/hcInstoreTimeclockClient.mjs';
import {createHcContinuousSessionPg,initializeHcContinuousSessionPgFixture} from '../.security-source/services/security/hcContinuousSessionPg.mjs';
import {launchHostedProductReadProcess} from './hosted-product-read-process.mjs';
import {createPrivateProductPresentation} from './hosted-product-read-presentation.mjs';
import {createPublicScannerLookup} from '../.scanner-source/extension/product-scanner/scanner-public-lookup.mjs';
import {selectHcToolPolicySnapshot} from '../.security-source/services/security/hcToolPolicySnapshot.mjs';
import {createHcInstoreProductAuthority} from '../.security-source/services/security/hcInstoreProductAuthority.mjs';
import {createCatalogAlphaLifecycle} from '../.catalog-source/services/lightspeed/catalogAlphaLifecycle.js';
import {createCatalogAlphaManifestPointer} from '../.catalog-source/services/lightspeed/catalogAlphaManifestPointer.js';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
import {createCatalogAlphaProductProjection} from '../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';
import {createCatalogAlphaReviewedReferences} from '../.catalog-source/services/lightspeed/catalogAlphaReviewedReferences.js';
import {createCatalogAlphaReferenceDomain} from '../.catalog-source/services/lightspeed/catalogAlphaReferenceDomain.js';
import {catalogEvidenceDigest} from '../.catalog-source/services/lightspeed/catalogAlphaAdmission.js';
import {createLightspeedTransport} from '../.core-source/services/lightspeed/client.js';
import {createV10JanuaryReadProvider} from '../.core-source/services/lightspeed/januaryReadProvider.js';
import {fingerprintLightspeedPayload as hash} from '../.core-source/services/lightspeed/idempotency.js';

const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const scope={tenant:'hc-development-fixture',environment:'test',location:'O',sourceRef:'products'};
const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN'];
const refOps=['catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields'];
const routes=['/categories','/brands','/tags','/suppliers','/catalog/custom-fields','/products/P/custom-fields?variantId='];
const ops=['catalog.product.read','catalog.reference.read'];
const role=(reference,identifierKinds)=>({operations:reference?ops:[ops[0]],policy:{reference,identifierKinds,ids:['P','CAT','BR','TAG','SUP','D1'],fields:['productId','variantId','name','retail']}});
const assigned=toolPolicies=>({revision:'p1',tools:Object.keys(toolPolicies),operations:[...new Set(Object.values(toolPolicies).flatMap(v=>v.operations))],policy:{toolPolicies}});
test('R1/R2 private shared PIN login and real protected product HTTP, narrow release through real disposable PG',async t=>{
 const now=Date.now(),at=new Date(now-1000).toISOString(),expiresAt=new Date(now+120000).toISOString(),paths=[];
 let current=true,admitted=true,commissioned=true,lifecycle,host,fixture,withdrawAfter=false;
 const row={id:'REMOTE-P',name:'Fixture kit',sku:'0003',product_codes:[{type:'UPC',code:'0001'},{type:'CUSTOM',code:'0002'}]};
 let manifest={verified:true,scope,evidenceId:'review-1',provenance:'independently reviewed fixture',observedAt:at,expiresAt,format:'legacy',coverage:Object.fromEntries([...kinds,'NAME','TARGET'].map(k=>[k,true])),members:[{verified:true,providerId:row.id,productId:'P',variantId:null,name:row.name,active:true,collectionDigest:catalogEvidenceDigest(row),supplementalIdentifiers:[],detail:{verified:true,rowDigest:catalogEvidenceDigest(row),format:'legacy',fields:{name:{state:'VERIFIED',value:row.name},retail:{state:'VERIFIED',value:{amount:'5.00',currency:'USD',basis:'fixture-tax',supplierId:null,outletId:'O'}}},references:{}}}]};
 const records=[
  {path:'/api/2026-07/product_categories?page_size=1000&include=family',wire:{data:[{id:'CAT',name:'Games',parent_id:null}]},raw:[{id:'CAT',name:'Games',parent_id:null,path:'Games'}],data:[{id:'CAT',name:'Games',parentId:null}]},
  {path:'/api/2026-04/brands?page_size=1000',wire:{data:[{id:'BR',name:'Brand'}],links:{next:null}},raw:[{id:'BR',name:'Brand'}],data:[{id:'BR',name:'Brand'}]},
  {path:'/api/2026-04/tags?page_size=1000',wire:{data:[{id:'TAG',name:'Tag'}],links:{next:null}},raw:[{id:'TAG',name:'Tag'}],data:[{id:'TAG',name:'Tag'}]},
  {path:'/api/2026-04/suppliers?page_size=1000',wire:{data:[{id:'SUP',name:'Supplier'}],links:{next:null}},raw:[{id:'SUP',name:'Supplier'}],data:[{id:'SUP',name:'Supplier'}]},
  {path:'/api/2026-07/workflows/custom_fields?entity=product',wire:{data:[{id:'D1',name:'Color',title:'Color',type:'text'}]},raw:{data:[{id:'D1',name:'Color',title:'Color',type:'text'}]},data:[{definitionId:'D1',name:'Color',title:'Color',type:'text'}]},
  {path:'/api/2026-07/workflows/custom_fields/values?entity=product&entity_id=REMOTE-P',wire:{data:[{id:'D1',value:'0007'}]},raw:{data:[{id:'D1',value:'0007'}]},data:[{definitionId:'D1',value:'0007'}]}
 ];
 manifest=freeze({...manifest,referenceProofs:refOps.map((operation,i)=>{const input=i===5?{id:'P',variantId:null}:{},providerInput=i===5?{id:'REMOTE-P',variantId:null}:{},r=records[i];return {verified:true,operation,input,providerInput,rawDigest:hash(r.raw),attemptedPathDigests:[hash(r.path)],evidenceId:'reference-'+i,observedAt:at,expiresAt,complete:true,data:r.data}})});
 const providerOptions={domain:'fictional',token:'fixture',fetchImpl:async(url,o)=>{assert.equal(o.method,'GET');const path=url.split('.app')[1];paths.push(path);if(path==='/api/2026-07/products?page_size=1000')return new Response(JSON.stringify({data:[row],next:null}));if(path==='/api/2.0/products/REMOTE-P')return new Response(JSON.stringify({data:row}));const r=records.find(x=>x.path===path);if(!r)throw Error('unexpected fixture path');return new Response(JSON.stringify(r.wire));}};
 const provider=createV10JanuaryReadProvider({transport:createLightspeedTransport({...providerOptions,mutationsAllowed:false,readRetries:0}),scope});
 const pointer=createCatalogAlphaManifestPointer({scope,invalidateSource:()=>lifecycle.invalidate(),maxEvents:10,maxRows:10,maxNodes:1000,maxBytes:65536,maxAgeMs:60000});
 lifecycle=createCatalogAlphaLifecycle({scope,provider,readReviewedManifest:pointer.readReviewedManifest,maxRows:10,maxDetails:2,maxConcurrent:2,maxAgeMs:60000});
 assert.equal(pointer.applyEvent(freeze({verified:true,scope,sequence:1,kind:'PUBLISH',manifest})).status,'PUBLISHED');assert.equal((await lifecycle.refresh()).status,'PUBLISHED');
 const currentScope=lifecycle.currentScope(),reviewed=createCatalogAlphaReviewedReferences({readReviewedManifest:pointer.readReviewedManifest,currentScope:lifecycle.currentScope,maxProofs:6});

 let origin='https://private.example.invalid';
 let browserProxy,directTls;
 const direct=process.env.HC_HOSTED_DIRECT_TLS==='1',bounded=process.env.HC_HOSTED_BOUNDED==='1';
 const policies={'91001':assigned({products:role(true,kinds),scanner:role(false,['UPC']),count:role(false,kinds)}),'91003':assigned({scanner:role(false,['UPC'])})};
 const makeQuery=(q,p)=>{const allowed=q.searchScope.identifierKinds.every(k=>p.policy.identifierKinds.includes(k));return {grant:{...q,revision:p.revision,allowed,restricted:false,visibility:'FULL_QUERY'},evaluateCandidate:c=>({...c,revision:p.revision,allowed:p.policy.ids.includes(c.target.id),restricted:false,fields:['productId','variantId','name','active'],identifierKinds:p.policy.identifierKinds,supplierIds:[]})}};
 const deployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
 const temporary=createServer();await new Promise((resolve,reject)=>temporary.once('error',reject).listen(0,'127.0.0.1',resolve));const port=temporary.address().port;await new Promise(resolve=>temporary.close(resolve));
 if(direct){origin='https://localhost:'+port;directTls=await makeHostedDeviceTlsFixture({deployment,origin,isCurrent:()=>admitted,t});}
 else if(process.env.HC_HOSTED_BROWSER==='1'){
  const dir=mkdtempSync(join(tmpdir(),'hc-hosted-browser-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',join(dir,'key'),'-out',join(dir,'cert')],{stdio:'ignore'});
  browserProxy=createHttpsServer({key:readFileSync(join(dir,'key')),cert:readFileSync(join(dir,'cert'))},(incoming,outgoing)=>{
   const forward=request({hostname:'127.0.0.1',port,method:incoming.method,path:incoming.url,headers:incoming.headers},remote=>{outgoing.writeHead(remote.statusCode,remote.headers);remote.pipe(outgoing)});
   forward.on('error',()=>{if(!outgoing.headersSent)outgoing.writeHead(503);outgoing.end()});incoming.pipe(forward);
  });
  await new Promise((resolve,reject)=>browserProxy.once('error',reject).listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>browserProxy.close(resolve)));origin='https://127.0.0.1:'+browserProxy.address().port;
 }
 const config={enabled:true,environment:'test',deployment,origin,basePath:'/HobbyCorner',tenant:scope.tenant,audience:'hc-dev-fixture',listenHost:'127.0.0.1',port,releaseOperations:bounded?['product.read']:['catalog.lookup','catalog.name','catalog.selection','product.read']};
 const environment={RAILWAY_PROJECT_ID:deployment.projectId,RAILWAY_ENVIRONMENT_ID:deployment.environmentId,PORT:String(port)};
 let sessionClosed=false;
 const ports={...createPrivateProductPresentation(bounded?{reviewedReadTarget:{productId:'P',variantId:null}}:{}),verifyCommissioning:()=>commissioned,admitHost:()=>admitted?{site:'store',device:'desk',generation:'g1'}:null,...(directTls?directTls.ports:{}),openSessionDependencies:async()=>{
   const u=new URL(process.env.HC_TEST_DATABASE_URL);
   if(!['postgres:','postgresql:'].includes(u.protocol)||!['127.0.0.1','localhost'].includes(u.hostname)||u.pathname!=='/hc_test'||u.username!=='hc_test'||u.search||u.hash)throw Error('Explicit local disposable hc_test required');
   const schema='hc_session_fixture_'+randomBytes(16).toString('hex');
   const identityFixture=await startDevelopmentPinFixture({enabled:true,environment:'test',createIdentityClient:createHcInstoreTimeclockClient});
   const pool=new pg.Pool({connectionString:u.href,max:4});
   const close=async()=>{if(sessionClosed)return;sessionClosed=true;try{await pool.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE')}finally{try{await pool.end()}finally{await identityFixture.close()}}};
   try{
    await initializeHcContinuousSessionPgFixture({pool,schema,tenant:scope.tenant,environment:'test'});
    const storage=createHcContinuousSessionPg({pool,schema,tenant:scope.tenant,environment:'test',isCurrent:()=>!sessionClosed});
    const states=new Map();let permissionLoads=0;
    for(const profile of identityFixture.profiles){const state={employeeId:profile.employeeId,expectedVersion:0,status:profile.active?'ACTIVE':'INACTIVE',employmentGeneration:randomBytes(16).toString('hex'),permissionSnapshot:policies[profile.employeeId]??assigned({})};assert.ok(await storage.publishState(state));states.set(profile.employeeId,{...state,expectedVersion:1})}
    fixture={fixturePin:identityFixture.fixturePin,metrics:()=>({...identityFixture.metrics(),permissionLoads}),withdrawEmployee:id=>{const prior=states.get(id);return !!prior&&storage.publishState({...prior,status:'INACTIVE',employmentGeneration:randomBytes(16).toString('hex')})}};
    return {identity:identityFixture.identity,store:storage.store,continuousSession:{...storage.continuousSession,loadPermissions:q=>{permissionLoads++;return storage.continuousSession.loadPermissions(q)}},admitLogin:()=>true,readAdmittedProfiles:()=>({verified:true,revision:'fixture-roster',profiles:structuredClone(identityFixture.profiles)}),close};
   }catch(e){await close();throw e}
 },admitTool:({tool,lease})=>selectHcToolPolicySnapshot(lease.permissionSnapshot,tool).status==='SELECTED',buildProtectedReads:({session,resolveTool,readSessionToken})=>{
  const authority=createHcInstoreProductAuthority({enabled:true,session,requestBound:true,sessionPermissions:true,toolScopedPermissions:true,specialOrdersSearch:true,essentialReads:true,resolveTool,readScope:()=>current?{site:'store',scope:currentScope}:null,readEssentialScope:()=>current?{site:'store',scope:currentScope}:null,readGrant:(q,p)=>({...q,revision:p.revision,allowed:p.policy.ids.includes(q.target.id),restricted:false,fields:p.policy.fields,identifierKinds:[],supplierIds:[]}),readQueryPolicy:makeQuery,readEssentialPolicy:(q,p)=>({grant:{...q,revision:p.revision,allowed:p.policy.reference,restricted:false,visibility:q.readScope.mode},evaluateCandidate:c=>({...c,revision:p.revision,allowed:p.policy.ids.includes(c.target.id)&&(!c.target.definitionId||p.policy.ids.includes(c.target.definitionId)),restricted:false})}),checkAuthorityFence:()=>current?'CURRENT':'UNAVAILABLE'});
  const requestDomains={createAdapters({authorizeProjection,readRetrievalReceipt}){return createCatalogAlphaReferenceDomain({fingerprint:hash,readRetrievalReceipt,readReviewedReference:q=>current?reviewed.readReviewedReference(q):null,readMapping:lifecycle.source.readMapping,authorizeProjection})}};
  return {authority,readSessionToken,requireFinalAuthority:true,classifyActivity:()=>{if(withdrawAfter)current=false;return true},catalogProofIndex:lifecycle.catalogProofIndex,requestDomains,composition:{createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent:lifecycle.source.readCurrent,readMapping:lifecycle.source.readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:lifecycle.source.readObservation},provider:providerOptions}};
 }};
 host=await launchHostedProductReadProcess({config,ports,environment});
 t.after(()=>host.close());
 const base=(direct?'https':'http')+'://127.0.0.1:'+host.address.port+'/HobbyCorner';
 const call=(path,{method='GET',body,cookie,source=origin,headers={},device='store'}={})=>new Promise((resolve,reject)=>{const raw=body===undefined?null:JSON.stringify(body);const req=(direct?httpsRequest:request)(base+path,{method,...(direct?directTls.requestOptions(device):{}),headers:{Host:new URL(origin).host,...(source?{Origin:source}:{}),...(cookie?{Cookie:cookie}:{}),...(raw!==null?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw)}:{}),...headers}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,body:res.headers['content-type']?.includes('application/json')?JSON.parse(Buffer.concat(chunks).toString()):Buffer.concat(chunks).toString(),headers:res.headers}))});req.on('error',reject);req.end(raw??undefined)});
 const login=(id='91001',extra={})=>call('/private/session/login',{method:'POST',body:{employeeId:id,pin:fixture.fixturePin(id)},...extra});
 const product='/tools/product-manager/api/hc/v1',scanner='/tools/product-scanner/api/hc/v1',count='/tools/inventory-counting/api/hc/v1';
 commissioned=false;assert.equal((await call('/private/session/roster')).status,403);commissioned=true;
 if(direct){await assert.rejects(call('/',{device:null}));await assert.rejects(call('/',{device:'foreign'}));assert.equal((await call('/',{device:'unenrolled'})).status,403);assert.equal((await call('/',{device:'home'})).status,200);}else assert.equal((await fetch('http://127.0.0.1:'+host.address.port+'/healthz')).status,200);
 admitted=false;assert.equal((await call('/private/session/roster')).status,403);assert.equal((await call('/')).status,403);admitted=true;
 const signIn=await call('/');assert.equal(signIn.status,200);assert.match(signIn.body,/Employee PIN sign-in/);assert.match(signIn.headers['content-security-policy'],/frame-ancestors 'none'/);assert.equal((await call('/login.js')).status,200);assert.equal((await call('/tools/product-manager/mount.js')).status,401);assert.equal((await call('/tools/product-manager/assets/operational/mount.mjs')).status,401);
 assert.equal((await login('91001',{source:'https://evil.invalid'})).status,403);assert.equal((await call(product+'/catalog/lookup?value=0001')).status,401);
 const roster=await call('/private/session/roster');assert.deepEqual(roster.body.profiles.map(p=>p.employeeId),['91001','91002','91003']);
 const signed=await login();assert.equal(signed.status,200);const cookie=signed.headers['set-cookie'][0].split(';')[0];assert.match(signed.headers['set-cookie'][0],/; Path=\/; Secure; HttpOnly; SameSite=Strict$/);assert.ok(!JSON.stringify(signed.body).includes(cookie.split('=')[1]));
 const page=await call('/tools/product-manager/',{cookie});assert.equal(page.status,200);assert.match(page.body,/id="pm"/);for(const asset of ['/tools/product-manager/mount.js','/tools/product-manager/assets/operational/mount.mjs','/tools/product-manager/assets/rehearsal/core-alpha-view.mjs','/tools/product-manager/assets/operational/page.css']){const got=await call(asset,{cookie});assert.equal(got.status,200);assert.equal(got.headers['cache-control'],'no-store')}
 assert.equal((await call('/tools/product-manager/assets/operational/mount.mjs?x=1',{cookie})).status,404);assert.equal((await call('/tools/product-manager/assets/operational%2fmount.mjs',{cookie})).status,403);
 if(bounded){
  for(const path of ['/catalog/lookup?kind=UPC&value=0001','/catalog/search?q=Fixture','/catalog/selection?productId=P&variantId=','/categories','/inventory/products/P?variantId='])assert.equal((await call(product+path,{cookie})).status,404);
  const detail=await call(product+'/products/P?variantId=',{cookie});assert.equal(detail.status,200);assert.equal(detail.body.data.retail.amount,'5.00');
  assert.equal((await call(product+'/products/P?variantId=',{cookie,method:'POST'})).status,405);
  assert.deepEqual(fixture.metrics(),{pinReads:1,statusReads:0,limiterWrites:1,permissionLoads:1});
 }else{
 for(const [route,value] of [[product,'0003'],[count,'0002'],[scanner,'0001']]){const r=await call(route+'/catalog/lookup?'+(route===scanner?'kind=UPC&':'')+'value='+value,{cookie});assert.equal(r.status,200);assert.equal(r.body.data.candidates[0].productId,'P')}
 assert.equal(paths.length,1);assert.equal((await call(scanner+'/catalog/lookup?value=0001',{cookie})).status,403);
 assert.equal((await call(product+'/inventory/products/P?variantId=',{cookie})).status,404);
 const detail=await call(product+'/products/P?variantId=',{cookie});assert.equal(detail.status,200);assert.equal(detail.body.data.retail.amount,'5.00');
 const scannerLookup=createPublicScannerLookup({request:async(op,q)=>{const path=op==='product.read'?'/products/'+q.productId:{'catalog.lookup':'/catalog/lookup','catalog.name':'/catalog/search','catalog.selection':'/catalog/selection'}[op];return (await call(scanner+path+'?'+new URLSearchParams(op==='product.read'?{variantId:q.variantId}:q),{cookie})).body}});const selected=await scannerLookup.search('0001',{kind:'UPC'});assert.equal(selected.status,'SELECTED');const partial=await scannerLookup.details();assert.equal(partial.status,'DETAIL_PARTIAL');assert.equal(partial.fields.retail.amount,'5.00');
 for(const path of routes)assert.equal((await call(product+path,{cookie})).status,404);
 const before=paths.length;assert.equal((await call(scanner+'/categories',{cookie})).status,404);assert.equal(paths.length,before);assert.equal((await call(product+'/categories',{cookie,method:'POST'})).status,405);
 assert.deepEqual(fixture.metrics(),{pinReads:1,statusReads:0,limiterWrites:1,permissionLoads:1});
 }
 if(direct){
  const homeLogin=await login('91001',{device:'home'});assert.equal(homeLogin.status,200);
  const homeCookie=homeLogin.headers['set-cookie'][0].split(';')[0];
  assert.equal((await call('/private/session',{device:'home',cookie:homeCookie})).status,200);
  assert.equal((await call('/private/session',{device:'home',cookie})).status,401);
  directTls.revoke('home');assert.equal((await call('/private/session',{device:'home',cookie:homeCookie})).status,403);
  assert.equal((await call('/private/session',{cookie})).status,200);
  t.diagnostic('DIRECT_MTLS: distinct store/home device admission and PIN session; foreign/no cert/unenrolled and cross-device cookie/revoked device denied; protected store GET passed');
 }
 if(browserProxy){await new Promise((resolve,reject)=>{const child=spawn(process.env.HC_HOSTED_PYTHON||'python3',['shared-web/hosted-product-read-browser.py'],{stdio:['pipe','pipe','pipe']});let output='';const timer=setTimeout(()=>{child.kill();reject(Error('Hosted browser timeout'))},60000);child.stdout.on('data',v=>output+=v.toString());child.stderr.resume();child.on('error',e=>{clearTimeout(timer);reject(e)});child.on('close',code=>{clearTimeout(timer);if(code===0&&output.includes('PASS_HOSTED_BROWSER 1280')&&output.includes('PASS_HOSTED_BROWSER 390')){t.diagnostic(output.trim());resolve()}else reject(Error('Hosted browser acceptance failed: '+output.trim()))});child.stdin.end(JSON.stringify({origin,pin:fixture.fixturePin('91001'),bounded}))});}
 withdrawAfter=true;assert.equal((await call(product+'/products/P?variantId=',{cookie})).status,503);withdrawAfter=false;current=true;
 assert.equal(await fixture.withdrawEmployee('91001'),true);assert.equal((await call(product+(bounded?'/products/P?variantId=':'/catalog/lookup?value=0001'),{cookie})).status,401);assert.equal((await call('/tools/product-manager/mount.js',{cookie})).status,401);
 t.diagnostic('R1_R2 '+JSON.stringify({metrics:fixture.metrics(),providerGets:paths.length,referenceRoutesReleased:0}));
});

test('Process rejects wrong deployment metadata before opening any owner dependencies',async()=>{assert.equal(await launchHostedProductReadProcess(),null);await assert.rejects(launchHostedProductReadProcess({config:{enabled:true,deployment:{projectId:'x',environmentId:'y'},port:8080},environment:{RAILWAY_PROJECT_ID:'wrong'}}),/metadata mismatch/);});
