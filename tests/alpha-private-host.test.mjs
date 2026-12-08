// Actual encrypted Timeclock owner fixture + Security cookie/session/evaluator + Core protected HTTP.
// Fictional reviewed source only. No real credentials, employee, actual vendor, listener deployment or browser claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {request,createServer} from 'node:http';
import {startDevelopmentPinFixture} from '../.timeclock-source/timeclock/management/development-pin-fixture.mjs';
import {startHcTimeclockDevelopmentSession} from '../.security-source/tests/fixtures/hcTimeclockDevelopmentSession.mjs';
import {createHcPrivateDevelopmentBrowserSession} from '../.security-source/tests/fixtures/hcPrivateDevelopmentBrowserSession.mjs';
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
import {createLightspeedTransport} from '../services/lightspeed/client.js';
import {createV10JanuaryReadProvider} from '../services/lightspeed/januaryReadProvider.js';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';
import {startCoreHostedProductReads} from '../services/lightspeed/alphaHostedProductReads.mjs';
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const scope={tenant:'hc-development-fixture',environment:'test',location:'O',sourceRef:'products'};
const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN'];
const refOps=['catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields'];
const routes=['/categories','/brands','/tags','/suppliers','/catalog/custom-fields','/products/P/custom-fields?variantId='];
const ops=['catalog.product.read','catalog.reference.read'];
const role=(reference,identifierKinds)=>({operations:reference?ops:[ops[0]],policy:{reference,identifierKinds,ids:['P','CAT','BR','TAG','SUP','D1'],fields:['productId','variantId','name','retail']}});
const assigned=toolPolicies=>({revision:'p1',tools:Object.keys(toolPolicies),operations:[...new Set(Object.values(toolPolicies).flatMap(v=>v.operations))],policy:{toolPolicies}});
test('R1/R2 private shared PIN login and real protected product/reference HTTP, incremental release',async t=>{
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

 const origin='https://private.example.invalid';
 const policies={'91001':assigned({products:role(true,kinds),scanner:role(false,['UPC']),count:role(false,kinds)}),'91003':assigned({scanner:role(false,['UPC'])})};
 const makeQuery=(q,p)=>{const allowed=q.searchScope.identifierKinds.every(k=>p.policy.identifierKinds.includes(k));return {grant:{...q,revision:p.revision,allowed,restricted:false,visibility:'FULL_QUERY'},evaluateCandidate:c=>({...c,revision:p.revision,allowed:p.policy.ids.includes(c.target.id),restricted:false,fields:['productId','variantId','name','active'],identifierKinds:p.policy.identifierKinds,supplierIds:[]})}};
 host=await startCoreHostedProductReads({enabled:true,deployment:{projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'},origin,basePath:'/HobbyCorner',tenant:scope.tenant,audience:'hc-dev-fixture',listenHost:'127.0.0.1',releaseOperations:['catalog.lookup','catalog.name','catalog.selection','product.read',...refOps],verifyCommissioning:()=>commissioned,admitHost:()=>admitted?{site:'store',device:'desk',generation:'g1'}:null,buildSession:async({verifyContext,verifyHostAdmission})=>{fixture=await startHcTimeclockDevelopmentSession({enabled:true,environment:'test',startIdentityFixture:startDevelopmentPinFixture,assignedPolicies:policies,verifyContext,admitLogin:()=>true});return {session:fixture.session,browserSession:createHcPrivateDevelopmentBrowserSession({enabled:true,environment:'test',privateOrigin:origin,verifyHostAdmission,session:fixture.session,profiles:fixture.profiles}),close:fixture.close}},admitTool:({tool,lease})=>selectHcToolPolicySnapshot(lease.permissionSnapshot,tool).status==='SELECTED',renderTool:({res,tool})=>{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({tool}))},buildProtectedReads:({session,resolveTool,readSessionToken})=>{
  const authority=createHcInstoreProductAuthority({enabled:true,session,requestBound:true,sessionPermissions:true,toolScopedPermissions:true,specialOrdersSearch:true,essentialReads:true,resolveTool,readScope:()=>current?{site:'store',scope:currentScope}:null,readEssentialScope:()=>current?{site:'store',scope:currentScope}:null,readGrant:(q,p)=>({...q,revision:p.revision,allowed:p.policy.ids.includes(q.target.id),restricted:false,fields:p.policy.fields,identifierKinds:[],supplierIds:[]}),readQueryPolicy:makeQuery,readEssentialPolicy:(q,p)=>({grant:{...q,revision:p.revision,allowed:p.policy.reference,restricted:false,visibility:q.readScope.mode},evaluateCandidate:c=>({...c,revision:p.revision,allowed:p.policy.ids.includes(c.target.id)&&(!c.target.definitionId||p.policy.ids.includes(c.target.definitionId)),restricted:false})}),checkAuthorityFence:()=>current?'CURRENT':'UNAVAILABLE'});
  const requestDomains={createAdapters({authorizeProjection,readRetrievalReceipt}){return createCatalogAlphaReferenceDomain({fingerprint:hash,readRetrievalReceipt,readReviewedReference:q=>current?reviewed.readReviewedReference(q):null,readMapping:lifecycle.source.readMapping,authorizeProjection})}};
  return {authority,readSessionToken,requireFinalAuthority:true,classifyActivity:()=>{if(withdrawAfter)current=false;return true},catalogProofIndex:lifecycle.catalogProofIndex,requestDomains,composition:{createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent:lifecycle.source.readCurrent,readMapping:lifecycle.source.readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:lifecycle.source.readObservation},provider:providerOptions}};
 }});
 t.after(()=>host.close());
 const base='http://127.0.0.1:'+host.address.port+'/HobbyCorner';
 const call=(path,{method='GET',body,cookie,source=origin,headers={}}={})=>new Promise((resolve,reject)=>{const raw=body===undefined?null:JSON.stringify(body);const req=request(base+path,{method,headers:{Host:'private.example.invalid',...(source?{Origin:source}:{}),...(cookie?{Cookie:cookie}:{}),...(raw!==null?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw)}:{}),...headers}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks).toString()),headers:res.headers}))});req.on('error',reject);req.end(raw??undefined)});
 const login=(id='91001',extra={})=>call('/private/session/login',{method:'POST',body:{employeeId:id,pin:fixture.fixturePin(id)},...extra});
 const product='/tools/product-manager/api/hc/v1',scanner='/tools/product-scanner/api/hc/v1',count='/tools/inventory-counting/api/hc/v1';
 commissioned=false;assert.equal((await call('/private/session/roster')).status,403);commissioned=true;
 assert.equal((await fetch('http://127.0.0.1:'+host.address.port+'/healthz')).status,200);
 admitted=false;assert.equal((await call('/private/session/roster')).status,403);admitted=true;
 assert.equal((await login('91001',{source:'https://evil.invalid'})).status,403);assert.equal((await call(product+'/catalog/lookup?value=0001')).status,401);
 const roster=await call('/private/session/roster');assert.deepEqual(roster.body.profiles.map(p=>p.employeeId),['91001','91002','91003']);
 const signed=await login();assert.equal(signed.status,200);const cookie=signed.headers['set-cookie'][0].split(';')[0];assert.match(signed.headers['set-cookie'][0],/; Path=\/; Secure; HttpOnly; SameSite=Strict$/);assert.ok(!JSON.stringify(signed.body).includes(cookie.split('=')[1]));
 assert.equal((await call('/tools/product-manager/',{cookie})).status,200);
 for(const [route,value] of [[product,'0003'],[count,'0002'],[scanner,'0001']]){const r=await call(route+'/catalog/lookup?'+(route===scanner?'kind=UPC&':'')+'value='+value,{cookie});assert.equal(r.status,200);assert.equal(r.body.data.candidates[0].productId,'P')}
 assert.equal(paths.length,1);assert.equal((await call(scanner+'/catalog/lookup?value=0001',{cookie})).status,403);
 assert.equal((await call(product+'/inventory/products/P?variantId=',{cookie})).status,404);
 const detail=await call(product+'/products/P?variantId=',{cookie});assert.equal(detail.status,200);assert.equal(detail.body.data.retail.amount,'5.00');
 for(let i=0;i<routes.length;i++){const r=await call(product+routes[i],{cookie});assert.equal(r.status,200,refOps[i]);assert.deepEqual(r.body.data,records[i].data)}
 const before=paths.length;assert.equal((await call(scanner+'/categories',{cookie})).status,403);assert.equal(paths.length,before);assert.equal((await call(product+'/categories',{cookie,method:'POST'})).status,405);
 assert.deepEqual(fixture.metrics(),{pinReads:1,statusReads:0,limiterWrites:1,permissionLoads:1});
 withdrawAfter=true;assert.equal((await call(product+'/categories',{cookie})).status,503);withdrawAfter=false;current=true;
 assert.equal(fixture.withdrawEmployee('91001'),true);assert.equal((await call(product+'/catalog/lookup?value=0001',{cookie})).status,401);
 t.diagnostic('R1_R2 '+JSON.stringify({metrics:fixture.metrics(),providerGets:paths.length,referenceRoutes:6}));
});

test('Hosted release is disabled by default, rejects wrong project and unreviewed startup before session construction',async()=>{assert.equal(await startCoreHostedProductReads(),null);await assert.rejects(startCoreHostedProductReads({enabled:true,environment:'production'}));await assert.rejects(startCoreHostedProductReads({enabled:true,deployment:{projectId:'wrong'}}));});

test('exact static Web presentation: root and prefix, passive lease and withdrawal',async()=>{
 const {createAlphaPrivateHost,createAlphaPrivateBindings}=await import('../services/lightspeed/alphaPrivateHost.mjs');
 for(const basePath of ['', '/HobbyCorner']){
  let admitted=true,leaseCurrent=true,renderCount=0,reads=0,activity=0,permitted=true,withdraw=null;
  const bindings=createAlphaPrivateBindings({origin:'https://private.invalid',basePath,tenant:'fixture',audience:'tools',admitHost:()=>admitted?{site:'store',device:'desk',generation:'g1'}:null});
  const session={beginRequest:()=>({status:'AUTHENTICATED',checkCurrent:()=>leaseCurrent?'CURRENT':'NOT_VERIFIED',completeActivity:()=>{activity++;return true}})};
  const browserSession={login:()=>{},status:()=>{},logout:()=>{},listProfiles:()=>{},readSessionToken:req=>req.headers.cookie?'fixture':null};
  const dependencies={enabled:true,bindings,session,browserSession,protectedRead:()=>{reads++},admitTool:({tool})=>permitted&&tool==='products',renderTool:()=>{}};
  const paths=['/','/private.css','/login.js','/tools/product-manager/mount.js','/tools/product-manager/assets/operational/page.css','/tools/product-scanner/mount.js'];
  const presentation={paths,render:({path,tool})=>{renderCount++;assert.equal(tool,path.startsWith('/tools/')?'products':null);if(withdraw==='host')admitted=false;if(withdraw==='lease')leaseCurrent=false;return 'static '+path}};
  const host=createAlphaPrivateHost({...dependencies,presentation});
  const call=async(path,{cookie,method='GET',origin}={})=>{
   const req={url:basePath+path,method,headers:{host:'private.invalid',...(cookie?{cookie}:{}),...(origin?{origin}:{})}};
   let status,body,headers;const res={writeHead(s,h){status=s;headers=h;this.headersSent=true},end(b){body=b}};
   await host(req,res);assert.equal(req.url,basePath+path);return {status,body,headers};
  };
  assert.equal((await call('/')).status,200);
  assert.equal((await call('/private.css')).headers['Content-Type'],'text/css; charset=utf-8');
  assert.equal((await call('/login.js',{method:'POST'})).status,405);
  assert.equal((await call('/tools/product-manager/mount.js')).status,401);
  assert.equal((await call('/tools/product-manager/mount.js',{cookie:'fixture'})).status,200);
  assert.equal((await call('/tools/product-manager/assets/operational/page.css',{cookie:'fixture'})).status,200);
  assert.equal((await call('/tools/product-scanner/mount.js',{cookie:'fixture'})).status,403);
  permitted=false;assert.equal((await call('/tools/product-manager/mount.js',{cookie:'fixture'})).status,403);permitted=true;
  const before=renderCount;
  for(const p of ['/tools/product-manager/assets/unlisted.js','/login.js?x=1','/tools/product-manager/assets/../mount.js','/tools/product-manager/assets/%2e%2e/mount.js'])assert.ok([403,404].includes((await call(p,{cookie:'fixture'})).status),p);
  assert.equal((await call('/',{origin:'https://other.invalid'})).status,403);assert.equal(renderCount,before);
  withdraw='lease';assert.equal((await call('/tools/product-manager/mount.js',{cookie:'fixture'})).status,503);leaseCurrent=true;
  withdraw='host';assert.equal((await call('/')).status,503);assert.equal((await call('/')).status,403);
  assert.equal(activity,0);assert.equal(reads,0);
  assert.throws(()=>createAlphaPrivateHost({...dependencies,presentation:{paths:['/tools/product-manager/api/hc/v1/products/P'],render:()=>''}}));
  assert.throws(()=>createAlphaPrivateHost({...dependencies,presentation:{paths:['/','/'],render:()=>''}}));
 }
});

import {createCoreFirstProductReadPorts,createCoreCanonicalFirstProductReadPorts} from '../services/lightspeed/coreFirstProductReadPorts.mjs';
import {createCatalogAlphaTargetOnly} from '../.catalog-source/services/lightspeed/catalogAlphaTargetOnly.mjs';
test('CR-05 target-only reviewed product port through existing PIN/session, Security and Catalog HTTP',async t=>{
 const now=Date.now(),at=new Date(now-1000).toISOString(),expiresAt=new Date(now+120000).toISOString();
 const row={id:'REMOTE-P',family_id:'FAMILY-P',variant_name:'Fixture kit',codes:[{type:'UPC',code:'0001'},{type:'CUSTOM',code:'0003'}],prices:{price_excluding_tax:'12.50'}};
 // Catalog's target-only release, not a full collection or lookup snapshot.
 const targetScope=freeze({...scope,revision:'reviewed-target-r1'});
 let proof=freeze({verified:true,profile:'hc.catalog.target-only/1',scope:targetScope,productId:'P',variantId:null,providerId:row.id,evidenceId:'review-1',provenance:'independently reviewed fictional source',observedAt:at,expiresAt,rowDigest:catalogEvidenceDigest(row),format:'2026-10',fields:{name:{state:'VERIFIED',value:row.variant_name}},references:{}});
 const targetOnly=createCatalogAlphaTargetOnly({scope:targetScope,readReviewedTarget:()=>proof,fingerprint:catalogEvidenceDigest,maxAgeMs:60000});
 assert.equal(targetOnly.readCurrent,undefined);
 let reviewCurrent,connectionOK=true,opens=0,reads=0,withdrawAfter=false,grantAllowed=true,fixture,changeRow=false;
 const review=freeze({reference:'reviewed-fixture-reference',domain:'fictional',scope:targetScope,target:{productId:'P',variantId:null,providerId:'REMOTE-P'},fields:['productId','variantId','name'],expiresAt,productApiVersion:'2026-10'});
 reviewCurrent=review;
 const deployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
 const config={enabled:true,deployment,review,readReviewedRelease:()=>reviewCurrent,confirmConnection:q=>connectionOK&&q.reference===review.reference&&q.domain===review.domain&&q.target.providerId===row.id,
 openReadConnection:q=>{opens++;assert.equal(q.reference,review.reference);return {reference:q.reference,domain:q.domain,token:'fixture',fetchImpl:async(url,o)=>{reads++;assert.equal(url,'https://fictional.retail.lightspeed.app/api/2026-10/products/REMOTE-P');assert.equal(o.method,'GET');assert.equal(o.redirect,'error');if(withdrawAfter)reviewCurrent=null;return new Response(JSON.stringify({data:changeRow?{...row,variant_name:'Unreviewed change'}:row}))}}},
 catalog:{targetOnly,createCatalogAlphaLookup,createCatalogAlphaTargetMapping,createCatalogAlphaProductProjection},
 security:{createHcInstoreProductAuthority,readScope:q=>({site:q.context.site,scope:review.scope}),readGrant:(q,p)=>({...q,revision:p.revision,allowed:grantAllowed,restricted:false,fields:['productId','variantId','name'],identifierKinds:[],supplierIds:[]}),checkAuthorityFence:()=> 'CURRENT',classifyActivity:()=>true}};
 assert.equal(createCoreFirstProductReadPorts(),null);
 assert.throws(()=>createCoreFirstProductReadPorts({...config,catalog:{...config.catalog,source:{}}}),/Exclusive Catalog/);
 assert.throws(()=>createCoreFirstProductReadPorts({...config,deployment:{projectId:'wrong'}}));
 // RM-02: reject retired, mixed and arbitrary target pairs before any owner
 // callback or provider connection can run. Retired IDs are negative test data.
 const retired={projectId:'c9c7d020-6fce-4b53-b308-8e7034c0b046',environmentId:'7efa9be9-b138-4d1b-872e-9ebba461c5fe'};
 let commissioningChecks=0,transportBuilds=0;
 for(const badDeployment of [retired,{...deployment,projectId:retired.projectId},{...deployment,environmentId:retired.environmentId},{...deployment,projectId:'unknown'},{...deployment,environmentId:'unknown'}]){
  assert.throws(()=>createCoreFirstProductReadPorts({...config,deployment:badDeployment}),/Exact owner release/);
  await assert.rejects(startCoreHostedProductReads({enabled:true,deployment:badDeployment,releaseOperations:['product.read'],verifyCommissioning:()=>{commissioningChecks++;return true},admitHost:()=>null,buildSession:()=>{throw Error('no session')},buildProtectedReads:()=>{throw Error('no reads')},admitTool:()=>false,renderTool:()=>{}}),/Exact private release configuration/);
 }
 assert.equal(commissioningChecks,0);assert.equal(opens,0);assert.equal(reads,0);
 const unavailable=createCoreFirstProductReadPorts(config);connectionOK=false;assert.equal(await unavailable.verifySourceReady(),false);assert.equal(opens,0);connectionOK=true;
 const bad=createCoreFirstProductReadPorts({...config,openReadConnection:()=>({reference:'wrong',domain:'fictional',token:'fixture',fetchImpl:()=>{throw Error('no send')}})});
 await assert.rejects(bad.buildProtectedReads({session:{beginRequest:()=>{}},resolveTool:()=> 'products',readSessionToken:()=>null,operations:['product.read']}));
 const service={projectId:'f7e91de7-43f6-472e-b4ca-46b0623f8e0e',environmentId:'c562fbb2-8431-4beb-834d-6938b3a2ad10',serviceId:'ed2adc5f-686b-4cc7-98d8-15e50b4efe95'};
 let ownerChecks=0;
 const {deployment:consumerDeployment,openReadConnection,confirmConnection,...coreOptions}=config;
 const ownerConfig={...coreOptions,service,consumerDeployment,verifyService:q=>{
  ownerChecks++;assert.deepEqual(q.service,service);assert.deepEqual(q.consumerDeployment,deployment);assert.equal(q.operation,'product.read');assert.equal(Object.hasOwn(q,'token'),false);return confirmConnection(q)
 },readConnection:q=>{assert.deepEqual(q.service,service);return openReadConnection(q)}};
 assert.equal(createCoreCanonicalFirstProductReadPorts(),null);
 const {productApiVersion:removedVersion,...legacyReview}=review;
 assert.throws(()=>createCoreCanonicalFirstProductReadPorts({...ownerConfig,review:legacyReview}),/Exact canonical service/);
 for(const rejected of [{...ownerConfig,service:{...service,serviceId:'unknown'}},{...ownerConfig,service:{...service,projectId:deployment.projectId}},{...ownerConfig,consumerDeployment:{...deployment,projectId:service.projectId}},{...ownerConfig,environment:'production'}])assert.throws(()=>createCoreCanonicalFirstProductReadPorts(rejected));
 assert.equal(ownerChecks,0);assert.equal(opens,0);
 const ports=createCoreCanonicalFirstProductReadPorts(ownerConfig);
 connectionOK=false;assert.equal(await ports.verifySourceReady(),false);assert.equal(opens,0);connectionOK=true;
 assert.equal(await ports.verifySourceReady(),true);
 const origin='https://private.example.invalid',policies={'91001':assigned({products:role(false,kinds),scanner:role(false,kinds)})};
 const host=await startCoreHostedProductReads({enabled:true,deployment,origin,basePath:'/HobbyCorner',tenant:scope.tenant,audience:'hc-dev-fixture',listenHost:'127.0.0.1',releaseOperations:['product.read'],verifyCommissioning:ports.verifySourceReady,
  createTransportServer:handler=>{transportBuilds++;return createServer(handler)}, // isolated HTTP fixture only
  // These are fictional device labels ONLY; actual ingress must be supplied by Security.
  admitHost:req=>['store-fixture','home-fixture'].includes(req.headers['x-test-device'])?{site:'store',device:req.headers['x-test-device'],generation:'g1'}:null,
  buildSession:async({verifyContext,verifyHostAdmission})=>{fixture=await startHcTimeclockDevelopmentSession({enabled:true,environment:'test',startIdentityFixture:startDevelopmentPinFixture,assignedPolicies:policies,verifyContext,admitLogin:()=>true});return {session:fixture.session,browserSession:createHcPrivateDevelopmentBrowserSession({enabled:true,environment:'test',privateOrigin:origin,verifyHostAdmission,session:fixture.session,profiles:fixture.profiles}),close:fixture.close}},
  buildProtectedReads:ports.buildProtectedReads,admitTool:()=>true,renderTool:()=>{throw Error('not mounted')}});
 t.after(()=>host.close());
 const base='http://127.0.0.1:'+host.address.port+'/HobbyCorner',product='/tools/product-manager/api/hc/v1';
 const call=(path,{device='store-fixture',cookie,body,method='GET'}={})=>new Promise((resolve,reject)=>{
  const raw=body===undefined?null:JSON.stringify(body);const req=request(base+path,{method,headers:{Host:'private.example.invalid',Origin:origin,'X-Test-Device':device,...(cookie?{Cookie:cookie}:{}),...(raw?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw)}:{})}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks)),headers:res.headers}))});req.on('error',reject);req.end(raw??undefined);
 });
 const login=async device=>{const r=await call('/private/session/login',{device,method:'POST',body:{employeeId:'91001',pin:fixture.fixturePin('91001')}});assert.equal(r.status,200);return r.headers['set-cookie'][0].split(';')[0]};
 assert.equal((await call(product+'/products/P?variantId=')).status,401);
 assert.equal((await call('/private/session/roster',{device:'unregistered'})).status,403);
 const cookie=await login('store-fixture');
 for(const path of ['/products/OTHER?variantId=','/products/P?variantId=V','/catalog/lookup?value=0001','/inventory/products/P?variantId='])assert.ok([403,404,503].includes((await call(product+path,{cookie})).status));
 // Scanner has no commissioned tool mapping for this product-only release;
 // missing authority is unavailable (503), not an explicit grant denial (403).
 assert.equal((await call('/tools/product-scanner/api/hc/v1/products/P?variantId=',{cookie})).status,503);
 assert.equal(reads,0);
 assert.equal(reads,0);grantAllowed=false;assert.equal((await call(product+'/products/P?variantId=',{cookie})).status,403);assert.equal(reads,0);grantAllowed=true;
 const detail=await call(product+'/products/P?variantId=',{cookie});assert.equal(detail.status,200,JSON.stringify(detail.body));assert.deepEqual(detail.body.data,{productId:'P',variantId:null,name:'Fixture kit'});assert.equal(detail.body.complete,false);assert.equal(reads,1);
 assert.equal((await call(product+'/products/P?variantId=',{cookie,device:'home-fixture'})).status,401);
 const home=await login('home-fixture');assert.equal((await call(product+'/products/P?variantId=',{cookie:home,device:'home-fixture'})).status,200);assert.equal(reads,2);
 assert.equal((await call(product+'/products/P?variantId=',{cookie,method:'POST'})).status,405);assert.equal(reads,2);
 // Reciprocal exact Security PR152 local owner consumer (fictional identity/storage).
 const {createHcOwnerLocalPinSession}=await import('../.shared-auth-source/services/security/hcOwnerLocalPinSession.mjs');
 const {createHcInstoreProductAuthority:currentAuthority}=await import('../.shared-auth-source/services/security/hcInstoreProductAuthority.mjs');
 const {createCoreProductDomainRoute}=await import('../services/lightspeed/coreProductDomainRoute.mjs');
 let stored=null,revision='p1',pinCalls=0,domainLive=true;
 const employeeId='91001',generation='tc1-'+'a'.repeat(64),employee={id:employeeId,canLookup:true,employmentGeneration:generation};
 const sessionScope={tenant:scope.tenant,environment:'test',audience:'hc-tools',site:'store',device:'fixture',generation:'v1'};
 const state=()=>({employeeId,status:'ACTIVE',employmentGeneration:generation,permissionRevision:revision});
 const owner=createHcOwnerLocalPinSession({tenant:scope.tenant,audience:'hc-tools',resolveLoginBucket:async s=>domainLive&&s.device==='fixture'?'device:fixture':null,authenticatePin:async pin=>{pinCalls++;return pin==='0123'?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'}},authority:{isCurrent:async()=>domainLive,verifyCaller:async()=>true,legacyIdentity:{authorize:async()=>employee},admitLogin:async()=>true,store:{insert:async r=>{stored=structuredClone(r);return true},get:async()=>structuredClone(stored),readCurrent:async()=>({record:structuredClone(stored),state:state(),idleMs:900000}),touch:async(k,rev,t,newIdle,lastActivityAt)=>{if(stored?.key!==k||stored.revision!==rev||stored.revoked)return false;stored={...stored,revision:rev+1,idleUntil:newIdle,lastActivityAt};return true},expireIfDue:async()=>true,revoke:async()=>{stored.revoked=true;return true}},continuousSession:{readState:async()=>state(),loadPermissions:async()=>({...assigned({products:role(false,kinds)}),revision}),readIdleMs:async()=>900000}}});
 const localLogin=await owner.invoke('login',sessionScope,Date.now()+8000,{pin:'0123'});assert.equal(localLogin.status,'AUTHENTICATED');
 const domain=owner.createDomainConsumer([createCoreProductDomainRoute({createPorts:()=>createCoreCanonicalFirstProductReadPorts({...ownerConfig,security:{...ownerConfig.security,createHcInstoreProductAuthority:currentAuthority}})})]);
 const domainReq={scope:sessionScope,deadline:Date.now()+6000,token:localLogin.token,routeId:'core-products-detail',input:{id:'P',variantId:null}};
 const result=await domain.execute(domainReq);assert.equal(result.status,'AUTHORIZED',JSON.stringify(result));assert.deepEqual(result.data.data,{productId:'P',variantId:null,name:'Fixture kit'});assert.equal(reads,3);
 assert.equal((await domain.execute({...domainReq,input:{id:'P',variantId:null,tool:'scanner'}})).status,'INVALID_INPUT');
 assert.notEqual((await domain.execute({...domainReq,input:{id:'OTHER',variantId:null}})).status,'AUTHORIZED');assert.equal(reads,3);
 domainLive=false;assert.notEqual((await domain.execute(domainReq)).status,'AUTHORIZED');assert.equal(reads,3);assert.equal(pinCalls,1);
 changeRow=true;assert.notEqual((await call(product+'/products/P?variantId=',{cookie})).status,200);assert.equal(reads,4);changeRow=false;
 withdrawAfter=true;assert.notEqual((await call(product+'/products/P?variantId=',{cookie})).status,200);assert.equal(reads,5);
 assert.equal(await ports.verifySourceReady(),false);assert.equal((await call(product+'/products/P?variantId=',{cookie})).status,403);assert.equal(reads,5);assert.ok(opens>=2);
 assert.equal(transportBuilds,1);assert.ok(ownerChecks>0);
 t.diagnostic('CR05 fictional only: exact egress, '+JSON.stringify({opens,reads,transportBuilds,ownerChecks,metrics:fixture.metrics()}));
});


test('Permanent website prefix, reviewed ingress and session-only release do not require a vendor connection',async t=>{
 const origin='https://timcorp-projects.com',basePath='/HobbyCorner',deployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
 let fixture,admitted=true,commissioned=true,checks=0,builds=0,transportBuilds=0;
 const config={enabled:true,sessionOnly:true,releaseOperations:[],deployment,origin,basePath,tenant:scope.tenant,audience:'hc-dev-fixture',listenHost:'127.0.0.1',
  verifyCommissioning:facts=>{checks++;assert.equal(facts.origin,origin);assert.equal(facts.basePath,basePath);assert.equal(facts.sessionOnly,true);assert.deepEqual(facts.operations,[]);return commissioned},
  admitHost:()=>admitted?{site:'store',device:'desk',generation:'g1'}:null,
  // Test transport only; the real permanent website MUST use the approved
  // Security/Timcorp ingress and current device admission, not these stubs.
  createTransportServer:handler=>{transportBuilds++;return createServer(handler)},
  buildSession:async({verifyContext,verifyHostAdmission})=>{builds++;fixture=await startHcTimeclockDevelopmentSession({enabled:true,environment:'test',startIdentityFixture:startDevelopmentPinFixture,assignedPolicies:{'91001':assigned({products:role(false,kinds)})},verifyContext,admitLogin:()=>true});return {session:fixture.session,browserSession:createHcPrivateDevelopmentBrowserSession({enabled:true,environment:'test',privateOrigin:origin,verifyHostAdmission,session:fixture.session,profiles:fixture.profiles}),close:fixture.close}},
  admitTool:({tool,lease})=>selectHcToolPolicySnapshot(lease.permissionSnapshot,tool).status==='SELECTED',
  renderTool:({res})=>{res.writeHead(200,{'Content-Type':'text/plain'});res.end('fixture mount')}
 };
 for(const invalid of [{basePath:''},{basePath:'/HobbyCorner/'},{createTransportServer:undefined},{releaseOperations:['product.read']},{sessionOnly:false},{buildProtectedReads:()=>{throw Error('no vendor')}}])await assert.rejects(startCoreHostedProductReads({...config,...invalid}));
 assert.equal(checks,0);assert.equal(builds,0);assert.equal(transportBuilds,0);
 const host=await startCoreHostedProductReads(config);t.after(()=>host.close());
 assert.deepEqual(host.operations,[]);
 const call=(path,{hostHeader='timcorp-projects.com',source=origin,cookie,body,method='GET',headers={}}={})=>new Promise((resolve,reject)=>{
  const raw=body===undefined?null:JSON.stringify(body);
  const req=request({hostname:'127.0.0.1',port:host.address.port,path,method,headers:{Host:hostHeader,...(source?{Origin:source}:{}),...(cookie?{Cookie:cookie}:{}),...(raw?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw)}:{}),...headers}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString(),headers:res.headers}))});req.on('error',reject);req.end(raw??undefined)
 });
 const loginPath=basePath+'/private/session/login',statusPath=basePath+'/private/session',product=basePath+'/tools/product-manager/api/hc/v1/products/P?variantId=';
 const data={employeeId:'91001',pin:fixture.fixturePin('91001')};
 assert.equal((await call('/private/session/login',{method:'POST',body:data})).status,403);
 assert.equal((await call(loginPath,{method:'POST',body:data,hostHeader:'hobby-corner-tools-web-development.up.railway.app',headers:{'X-Forwarded-Host':'timcorp-projects.com'}})).status,403);
 assert.equal((await call(loginPath,{method:'POST',body:data,source:'https://hc-january-portal-fixture-preview.up.railway.app'})).status,403);
 assert.equal((await call(loginPath,{method:'POST',body:data,headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 admitted=false;assert.equal((await call(loginPath,{method:'POST',body:data})).status,403);admitted=true;
 assert.equal(fixture.metrics().pinReads,0);
 const login=await call(loginPath,{method:'POST',body:data});assert.equal(login.status,200);const cookie=login.headers['set-cookie'][0].split(';')[0];
 assert.equal((await call(statusPath,{cookie})).status,200);
 assert.equal((await call(basePath+'/tools/product-manager/',{cookie})).status,200);
 assert.equal((await call(basePath+'/tools/product-scanner/',{cookie})).status,403);
 const held=await call(product,{cookie});assert.equal(held.status,503);assert.equal(JSON.parse(held.body).error.code,'READ_UNAVAILABLE');
 assert.equal((await call(product,{cookie,method:'POST'})).status,405);
 assert.equal((await call('/api/hc/v1/products/P?variantId=',{cookie})).status,403);
 assert.equal((await call(basePath+'/private/session/logout',{cookie,method:'POST'})).status,200);
 assert.notEqual((await call(product,{cookie})).status,200);
 commissioned=false;assert.equal((await call(statusPath,{cookie})).status,403);
 assert.equal(builds,1);assert.equal(transportBuilds,1);assert.equal(fixture.metrics().pinReads,1);
});
