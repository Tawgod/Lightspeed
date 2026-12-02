// R1/R2 single owner Core host + Security browser session. Synthetic loopback acceptance only.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {readFileSync} from 'node:fs';
import {sharedPortalStylesheet} from './portal.mjs';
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
import {createCatalogAlphaReferenceDomain} from '../.catalog-source/services/lightspeed/catalogAlphaReferenceDomain.js';
import {catalogEvidenceDigest} from '../.catalog-source/services/lightspeed/catalogAlphaAdmission.js';
import {createLightspeedTransport} from '../.core-source/services/lightspeed/client.js';
import {createV10JanuaryReadProvider} from '../.core-source/services/lightspeed/januaryReadProvider.js';
import {fingerprintLightspeedPayload as hash} from '../.core-source/services/lightspeed/idempotency.js';
import {createAlphaRuntime} from '../.core-source/services/lightspeed/alphaRuntime.js';
import {createAlphaPrivateBindings,startCorePrivateDevelopment} from '../.core-source/services/lightspeed/alphaPrivateHost.mjs';

const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const scope={tenant:'hc-development-fixture',environment:'test',location:'O',sourceRef:'products'};
const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN'];
const refOps=['catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields'];
const routes=['/categories','/brands','/tags','/suppliers','/catalog/custom-fields','/products/P/custom-fields?variantId='];
const ops=['catalog.product.read','catalog.reference.read'];
const role=(reference,identifierKinds)=>({operations:reference?ops:[ops[0]],policy:{reference,identifierKinds,ids:['P','CAT','BR','TAG','SUP','D1'],fields:['productId','variantId','name','retail']}});
const assigned=toolPolicies=>({revision:'p1',tools:Object.keys(toolPolicies),operations:[...new Set(Object.values(toolPolicies).flatMap(v=>v.operations))],policy:{toolPolicies}});

const base='/HobbyCorner',pm=base+'/tools/product-manager/',scanner=base+'/tools/product-scanner/';
const modulePaths=['operational/mount.mjs','operational/page-body.mjs','operational/page.css','operational/workspace.mjs','rehearsal/core-alpha-consumer.mjs','rehearsal/core-alpha-view.mjs'];
const assets=new Map(modulePaths.map(p=>[pm+'assets/'+p,readFileSync(new URL('../.pm-source/product-manager/'+p,import.meta.url),'utf8')]));
const scannerModules=['scanner-lookup.mjs','scanner-public-lookup.mjs','scanner-lookup-ui.mjs'];
for(const p of scannerModules)assets.set(scanner+'assets/'+p,readFileSync(new URL('../.scanner-source/extension/product-scanner/'+p,import.meta.url),'utf8'));
const scannerBody='<p>Protected lookup only — document intake and capture remain separate owner gates.</p><button id="logout" type="button">Sign out</button><p id="session-state" role="status">Shared session active</p><div id="scanner-lookup"><p id="lookup-mode"></p><form id="identifier-lookup"><label>Search mode<select id="scan-search-mode"><option value="identifier">Barcode / identifier</option><option value="name">Product name</option><option value="ranked">Ranked search</option></select></label><label>Search<input id="scan-identifier" maxlength="256" disabled></label><button type="button" disabled>Find product</button></form><p id="lookup-status" role="status"></p><div id="lookup-results"></div></div><script type="module" src="./mount.js"></script>';
const scannerScript=`import {mountScannerLookup} from './assets/scanner-lookup-ui.mjs';
const root=document.getElementById('scanner-lookup');let active=true,dispose,timer;
const invalidate=()=>{if(!active)return;active=false;clearInterval(timer);dispose?.();root.replaceChildren();document.getElementById('session-state').textContent='Shared session ended.';};
const check=async()=>{try{const r=await fetch('../../private/session',{cache:'no-store'});if(!r.ok||!(await r.json()).session?.tools?.includes('scanner')){invalidate();return false}return active}catch{invalidate();return false}};
const paths=Object.freeze({'catalog.lookup':'/catalog/lookup','catalog.name':'/catalog/search','catalog.selection':'/catalog/selection'});
const request=async(op,q)=>{if(!active)throw Error('SESSION_REQUIRED');let path,query;
 if(op==='product.read'){if(typeof q.productId!=='string'||! /^[A-Za-z0-9_-]{1,100}$/.test(q.productId))throw Error('INVALID');path='/products/'+encodeURIComponent(q.productId);query=new URLSearchParams({variantId:q.variantId});}
 else if(Object.hasOwn(paths,op)){path=paths[op];query=new URLSearchParams(q);}else throw Error('INVALID');
 const r=await fetch('./api/hc/v1'+path+'?'+query,{cache:'no-store'});if(r.status===401)invalidate();if(!active)throw Error('SESSION_REQUIRED');return await r.json();
};
if(await check()){dispose=mountScannerLookup(document,{request,fixture:true});if(typeof dispose!=='function'){invalidate();throw Error('SCANNER_MOUNT_UNAVAILABLE')}timer=setInterval(check,1000);document.getElementById('logout').addEventListener('click',async()=>{try{await fetch('../../private/session/logout',{method:'POST',headers:{'X-HC-Action':'1'}})}finally{invalidate();location.assign('../../');}});addEventListener('pagehide',invalidate);}`;
const html=(title,body)=>'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | Hobby Corner</title><link rel="stylesheet" href="'+base+'/private.css"><header class="topbar"><strong>Hobby Corner — Private development</strong></header><main><p class="notice">Synthetic development only. No real employee PIN, provider data, writes or public access.</p><h1>'+title+'</h1>'+body+'</main></html>';
const loginScript=`const form=document.querySelector('form');form.addEventListener('submit',async e=>{e.preventDefault();const data={employeeId:form.employeeId.value,pin:form.pin.value};form.pin.value='';try{const r=await fetch('./private/session/login',{method:'POST',headers:{'Content-Type':'application/json','X-HC-Action':'1'},body:JSON.stringify(data)});if(r.ok)location.assign('./tools/product-manager/');else document.querySelector('#status').textContent='Sign-in unavailable or denied.';}catch{document.querySelector('#status').textContent='Sign-in unavailable.';}});`;
const pmScript=`import {mountProductManager} from './assets/operational/mount.mjs';const root=document.querySelector('#pm');const listeners=new Set();let active=true;const invalidate=()=>{if(!active)return;active=false;for(const fn of [...listeners])fn();listeners.clear();document.querySelector('#session-state').textContent='Shared session ended.';};const check=async()=>{try{const r=await fetch('../../private/session',{cache:'no-store'});if(!r.ok||!(await r.json()).session?.tools?.includes('products')){invalidate();return false}return active}catch{invalidate();return false}};if(await check()){mountProductManager({root,get:async path=>{if(!active||!path.startsWith('/api/hc/v1/'))throw Error('SESSION_REQUIRED');const r=await fetch('.'+path,{cache:'no-store'});if(r.status===401)invalidate();return {status:r.status,body:await r.json()};},onSessionInvalidated:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}});const timer=setInterval(async()=>{if(!await check())clearInterval(timer)},1000);document.querySelector('#logout').addEventListener('click',async()=>{try{await fetch('../../private/session/logout',{method:'POST',headers:{'X-HC-Action':'1'}})}finally{invalidate();clearInterval(timer);location.assign('../../');}});addEventListener('pagehide',()=>{invalidate();clearInterval(timer)});}`;

export async function startPrivateDevelopment({enabled=false,environment,tls,now=Date.now}={}){
 if(enabled!==true||environment!=='test')return null;
 if(!tls?.key||!tls?.cert)throw Error('Explicit local TLS required');
 let origin,server,closeHost;
 const localRequest=req=>!!origin&&req.socket.remoteAddress==='127.0.0.1'&&req.headers.host===new URL(origin).host&&!Object.keys(req.headers).some(k=>k==='forwarded'||k.startsWith('x-forwarded-'));
 const reply=(res,status,body,type='application/json; charset=utf-8')=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(typeof body==='string'?body:JSON.stringify(body))};
 const deny=(res,status=403)=>reply(res,status,{error:'DENIED'});
 let handle;
 server=createServer(tls,(req,res)=>{if(!handle)return deny(res,503);Promise.resolve(handle(req,res)).catch(()=>{if(!res.headersSent)deny(res,503);else res.destroy()})});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 origin='https://127.0.0.1:'+server.address().port;
 const close=async()=>{if(server.listening)await new Promise(resolve=>server.close(resolve));await closeHost?.()};
 try{
 const stamp=Date.now(),at=new Date(stamp-1000).toISOString(),expiresAt=new Date(stamp+120000).toISOString(),paths=[];
 let current=true,admitted=true,lifecycle,host,withdrawAfter=false;
 const row={id:'REMOTE-P',name:'Fixture kit',sku:'0003',product_codes:[{type:'UPC',code:'0001'},{type:'CUSTOM',code:'0002'}]};
 const manifest=freeze({verified:true,scope,evidenceId:'review-1',provenance:'independently reviewed fixture',observedAt:at,expiresAt,format:'legacy',coverage:Object.fromEntries([...kinds,'NAME','TARGET'].map(k=>[k,true])),members:[{verified:true,providerId:row.id,productId:'P',variantId:null,name:row.name,active:true,collectionDigest:catalogEvidenceDigest(row),supplementalIdentifiers:[],detail:{verified:true,rowDigest:catalogEvidenceDigest(row),format:'legacy',fields:{name:{state:'VERIFIED',value:row.name},retail:{state:'VERIFIED',value:{amount:'5.00',currency:'USD',basis:'fixture-tax',supplierId:null,outletId:'O'}}},references:{}}}]});
 const records=[
  {path:'/api/2026-07/product_categories?page_size=1000&include=family',wire:{data:[{id:'CAT',name:'Games',parent_id:null}]},raw:[{id:'CAT',name:'Games',parent_id:null,path:'Games'}],data:[{id:'CAT',name:'Games',parentId:null}]},
  {path:'/api/2026-04/brands?page_size=1000',wire:{data:[{id:'BR',name:'Brand'}],links:{next:null}},raw:[{id:'BR',name:'Brand'}],data:[{id:'BR',name:'Brand'}]},
  {path:'/api/2026-04/tags?page_size=1000',wire:{data:[{id:'TAG',name:'Tag'}],links:{next:null}},raw:[{id:'TAG',name:'Tag'}],data:[{id:'TAG',name:'Tag'}]},
  {path:'/api/2026-04/suppliers?page_size=1000',wire:{data:[{id:'SUP',name:'Supplier'}],links:{next:null}},raw:[{id:'SUP',name:'Supplier'}],data:[{id:'SUP',name:'Supplier'}]},
  {path:'/api/2026-07/workflows/custom_fields?entity=product',wire:{data:[{id:'D1',name:'Color',title:'Color',type:'text'}]},raw:{data:[{id:'D1',name:'Color',title:'Color',type:'text'}]},data:[{definitionId:'D1',name:'Color',title:'Color',type:'text'}]},
  {path:'/api/2026-07/workflows/custom_fields/values?entity=product&entity_id=REMOTE-P',wire:{data:[{id:'D1',value:'0007'}]},raw:{data:[{id:'D1',value:'0007'}]},data:[{definitionId:'D1',value:'0007'}]}
 ];
 const providerOptions={domain:'fictional',token:'fixture',fetchImpl:async(url,o)=>{assert.equal(o.method,'GET');const path=url.split('.app')[1];paths.push(path);if(path==='/api/2026-07/products?page_size=1000')return new Response(JSON.stringify({data:[row],next:null}));if(path==='/api/2.0/products/REMOTE-P')return new Response(JSON.stringify({data:row}));const r=records.find(x=>x.path===path);if(!r)throw Error('unexpected fixture path');return new Response(JSON.stringify(r.wire));}};
 const provider=createV10JanuaryReadProvider({transport:createLightspeedTransport({...providerOptions,mutationsAllowed:false,readRetries:0}),scope});
 const pointer=createCatalogAlphaManifestPointer({scope,invalidateSource:()=>lifecycle.invalidate(),maxEvents:10,maxRows:10,maxNodes:1000,maxBytes:65536,maxAgeMs:60000});
 lifecycle=createCatalogAlphaLifecycle({scope,provider,readReviewedManifest:pointer.readReviewedManifest,maxRows:10,maxDetails:2,maxConcurrent:2,maxAgeMs:60000});
 assert.equal(pointer.applyEvent(freeze({verified:true,scope,sequence:1,kind:'PUBLISH',manifest})).status,'PUBLISHED');assert.equal((await lifecycle.refresh()).status,'PUBLISHED');
 const currentScope=lifecycle.currentScope(),proofs=new Map(refOps.map((op,i)=>{const input=i===5?{id:'P',variantId:null}:{},providerInput=i===5?{id:'REMOTE-P',variantId:null}:{},r=records[i];return [op,freeze({verified:true,operation:op,input,scope:currentScope,providerInput,rawDigest:hash(r.raw),attemptedPathDigests:[hash(r.path)],evidenceId:'reference-'+i,observedAt:at,expiresAt,complete:true,data:r.data})]}));
 const bindings=createAlphaPrivateBindings({origin,basePath:'/HobbyCorner',tenant:scope.tenant,audience:'hc-dev-fixture',admitHost:req=>admitted&&localRequest(req)?{site:'store',device:'desk',generation:'g1'}:null});
 const policies={'91001':assigned({products:role(true,kinds),scanner:role(false,kinds),count:role(false,kinds)}),'91003':assigned({scanner:role(false,['UPC'])})};
 const makeQuery=(q,p)=>{const allowed=q.searchScope.identifierKinds.every(k=>p.policy.identifierKinds.includes(k));return {grant:{...q,revision:p.revision,allowed,restricted:false,visibility:'FULL_QUERY'},evaluateCandidate:c=>({...c,revision:p.revision,allowed:p.policy.ids.includes(c.target.id),restricted:false,fields:['productId','variantId','name','active'],identifierKinds:p.policy.identifierKinds,supplierIds:[]})}};
 host=await startCorePrivateDevelopment({enabled:true,bindings,startSessionFixture:startHcTimeclockDevelopmentSession,startIdentityFixture:startDevelopmentPinFixture,createBrowserSession:createHcPrivateDevelopmentBrowserSession,assignedPolicies:policies,now,admitLogin:()=>true,admitTool:({tool,lease})=>selectHcToolPolicySnapshot(lease.permissionSnapshot,tool).status==='SELECTED',renderTool:({res,tool})=>tool==='products'?reply(res,200,html('Product Manager','<link rel="stylesheet" href="./assets/operational/page.css"><button id="logout" type="button">Sign out</button><p id="session-state" role="status">Shared session active</p><div id="pm"></div><script type="module" src="./mount.js"></script>'),'text/html; charset=utf-8'):reply(res,200,html(tool==='count'?'Inventory Counting':'Product Scanner',tool==='scanner'?scannerBody:'<p>Protected read port ready for owner integration. No operational page mounted.</p>'),'text/html; charset=utf-8'),buildProtectedRead:({session,resolveTool,readSessionToken})=>{
  const authority=createHcInstoreProductAuthority({enabled:true,session,requestBound:true,sessionPermissions:true,toolScopedPermissions:true,specialOrdersSearch:true,essentialReads:true,resolveTool,readScope:()=>current?{site:'store',scope:currentScope}:null,readEssentialScope:()=>current?{site:'store',scope:currentScope}:null,readGrant:(q,p)=>({...q,revision:p.revision,allowed:p.policy.ids.includes(q.target.id),restricted:false,fields:p.policy.fields,identifierKinds:[],supplierIds:[]}),readQueryPolicy:makeQuery,readEssentialPolicy:(q,p)=>({grant:{...q,revision:p.revision,allowed:p.policy.reference,restricted:false,visibility:q.readScope.mode},evaluateCandidate:c=>({...c,revision:p.revision,allowed:p.policy.ids.includes(c.target.id)&&(!c.target.definitionId||p.policy.ids.includes(c.target.definitionId)),restricted:false})}),checkAuthorityFence:()=>current?'CURRENT':'UNAVAILABLE'});
  const requestDomains={createAdapters({authorizeProjection,readRetrievalReceipt}){return createCatalogAlphaReferenceDomain({fingerprint:hash,readRetrievalReceipt,readReviewedReference:q=>current?proofs.get(q.operation):null,readMapping:lifecycle.source.readMapping,authorizeProjection})}};
  return createAlphaRuntime({enabled:true,releaseOperations:['catalog.lookup','catalog.name','catalog.selection','product.read',...refOps],protectedReads:{authority,readSessionToken,requireFinalAuthority:true,classifyActivity:()=>{if(withdrawAfter)current=false;return true},catalogProofIndex:lifecycle.catalogProofIndex,requestDomains,composition:{createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent:lifecycle.source.readCurrent,readMapping:lifecycle.source.readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:lifecycle.source.readObservation},provider:providerOptions}}});
 }});

 closeHost=host.close;
 handle=async(req,res)=>{
  if(!localRequest(req)||!admitted)return deny(res);
  const u=new URL(req.url,origin);
  if(u.origin!==origin||req.url.startsWith('//'))return deny(res);
  if(req.method==='GET'&&u.pathname===base+'/')return reply(res,200,html('Shared PIN sign-in','<form><label>Fictional employee ID <input name="employeeId" autocomplete="off" required></label><label>Fictional PIN <input name="pin" type="password" inputmode="numeric" autocomplete="off" required></label><button>Sign in</button></form><p id="status" role="status"></p><script src="./login.js" defer></script>'),'text/html; charset=utf-8');
  if(req.method==='GET'&&u.pathname===base+'/private.css')return reply(res,200,sharedPortalStylesheet,'text/css; charset=utf-8');
  if(req.method==='GET'&&u.pathname===base+'/login.js')return reply(res,200,loginScript,'text/javascript; charset=utf-8');
  // Static owner code contains no employee or provider records; never use this as a data port.
  // All protected tool pages, session endpoints and API calls go through Core + Security.
  if(req.method==='GET'&&u.pathname===pm+'mount.js')return reply(res,200,pmScript,'text/javascript; charset=utf-8');
  if(req.method==='GET'&&u.pathname===scanner+'mount.js')return reply(res,200,scannerScript,'text/javascript; charset=utf-8');
  if(req.method==='GET'&&assets.has(u.pathname))return reply(res,200,assets.get(u.pathname),u.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  return host.handler(req,res);
 };
 return Object.freeze({origin,fixturePin:host.fixturePin,withdrawEmployee:host.withdrawEmployee,metrics:()=>({...host.metrics(),providerCalls:paths.length}),withdrawHost:()=>{admitted=false},close});
 }catch(e){await close();throw e}
}
