// R1 Web composition. Loopback-only synthetic acceptance; NEVER a public ingress.
import {createServer} from 'node:https';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {sharedPortalStylesheet} from './portal.mjs';
import {startDevelopmentPinFixture} from '../.timeclock-source/timeclock/management/development-pin-fixture.mjs';
import {startHcTimeclockDevelopmentSession} from '../.security-source/tests/fixtures/hcTimeclockDevelopmentSession.mjs';
import {createHcInstoreProductAuthority} from '../.security-source/services/security/hcInstoreProductAuthority.mjs';
import {createAlphaProtectedReadHandler} from '../.core-source/services/lightspeed/alphaReadComposition.js';
import {createV10JanuaryReadProvider} from '../.core-source/services/lightspeed/januaryReadProvider.js';
import {createLightspeedTransport} from '../.core-source/services/lightspeed/client.js';
import {createCatalogAlphaLifecycle} from '../.catalog-source/services/lightspeed/catalogAlphaLifecycle.js';
import {createCatalogAlphaManifestPointer} from '../.catalog-source/services/lightspeed/catalogAlphaManifestPointer.js';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
import {createCatalogAlphaProductProjection} from '../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';
import {catalogEvidenceDigest} from '../.catalog-source/services/lightspeed/catalogAlphaAdmission.js';
const base='/HobbyCorner',pm=base+'/tools/product-manager/',api=pm+'api/hc/v1',cookie='__Host-hc-dev';
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const modulePaths=['operational/mount.mjs','operational/page-body.mjs','operational/page.css','rehearsal/core-alpha-consumer.mjs','rehearsal/core-alpha-view.mjs'];
const assets=new Map(modulePaths.map(p=>[pm+'assets/'+p,readFileSync(new URL('../.pm-source/product-manager/'+p,import.meta.url),'utf8')]));
const html=(title,body)=>'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | Hobby Corner</title><link rel="stylesheet" href="'+base+'/private.css"><header class="topbar"><strong>Hobby Corner — Private development</strong></header><main><p class="notice">Synthetic development only. No real employee PIN, provider data, writes or public access.</p><h1>'+title+'</h1>'+body+'</main></html>';
const loginScript=`const form=document.querySelector('form');form.addEventListener('submit',async e=>{e.preventDefault();const data={employeeId:form.employeeId.value,pin:form.pin.value};form.pin.value='';try{const r=await fetch('./session/login',{method:'POST',headers:{'Content-Type':'application/json','X-HC-Action':'1'},body:JSON.stringify(data)});if(r.ok)location.assign('./tools/product-manager/');else document.querySelector('#status').textContent='Sign-in unavailable or denied.';}catch{document.querySelector('#status').textContent='Sign-in unavailable.';}});`;
const pmScript=`import {mountProductManager} from './assets/operational/mount.mjs';const root=document.querySelector('#pm');const listeners=new Set();let active=true;const invalidate=()=>{if(!active)return;active=false;for(const fn of [...listeners])fn();listeners.clear();document.querySelector('#session-state').textContent='Shared session ended.';};const check=async()=>{try{const r=await fetch('../../session/status',{cache:'no-store'});if(!r.ok){invalidate();return false}return active}catch{invalidate();return false}};if(await check()){mountProductManager({root,get:async path=>{if(!active||!path.startsWith('/api/hc/v1/'))throw Error('SESSION_REQUIRED');const r=await fetch('.'+path,{cache:'no-store'});if(r.status===401)invalidate();return {status:r.status,body:await r.json()};},onSessionInvalidated:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}});const timer=setInterval(async()=>{if(!await check())clearInterval(timer)},1000);document.querySelector('#logout').addEventListener('click',async()=>{try{await fetch('../../session/logout',{method:'POST',headers:{'X-HC-Action':'1'}})}finally{invalidate();clearInterval(timer);location.assign('../../');}});addEventListener('pagehide',()=>{invalidate();clearInterval(timer)});}`;
export async function startPrivateDevelopment({enabled=false,environment,tls,now=Date.now}={}){
 if(enabled!==true||environment!=='test')return null;
 if(!tls?.key||!tls?.cert)throw Error('Explicit local TLS required');
 const ctx={tenant:'hc-development-fixture',environment:'test',site:'store',device:'desk',audience:'hc-dev-fixture',generation:randomBytes(12).toString('hex')};
 const admitted=new WeakSet(),tools=new WeakMap();
 const permission={operations:['catalog.product.read'],policy:{fields:['productId','variantId','name','active','retail'],identifierKinds:['SKU','UPC'],matchFields:['name'],targets:['P']}};
 const snapshot=toolPolicies=>({revision:'fixture-r1',tools:Object.keys(toolPolicies),operations:['catalog.product.read'],policy:{toolPolicies}});
 const identity=await startHcTimeclockDevelopmentSession({enabled:true,environment:'test',startIdentityFixture:startDevelopmentPinFixture,assignedPolicies:{'91001':snapshot({products:permission}),'91002':snapshot({products:permission}),'91003':snapshot({scanner:permission})},verifyContext:req=>admitted.has(req)?ctx:null,admitLogin:()=>true,now});
 let server,origin,closing;
 const close=()=>closing??=(async()=>{if(server?.listening)await new Promise(resolve=>server.close(resolve));await identity.close()})();
 try{
 const scope={tenant:ctx.tenant,environment:'test',location:'O',sourceRef:'fixture-products'},at=Date.now(),iso=t=>new Date(t).toISOString();
 const row={id:'fixture-vendor',name:'Fictional kit',sku:'0003',product_codes:[{type:'UPC',code:'0001'}]};
 const coverage=Object.fromEntries(['CUSTOM','UPC','EAN','ISBN','ITF','JAN','STORE_TAG','SKU','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','NAME','TARGET'].map(k=>[k,true]));
 const reviewed=freeze({verified:true,scope,evidenceId:'fixture-review',provenance:'fictional-reviewed-source',observedAt:iso(at-1000),expiresAt:iso(at+120000),format:'legacy',coverage,members:[{verified:true,providerId:row.id,productId:'P',variantId:'V',name:row.name,active:true,collectionDigest:catalogEvidenceDigest(row),supplementalIdentifiers:[],matchText:{description:[],supplierDescription:[],brand:[],manufacturer:[]},detail:{verified:true,rowDigest:catalogEvidenceDigest(row),format:'legacy',fields:{name:{state:'VERIFIED',value:row.name},retail:{state:'VERIFIED',value:{amount:'12.50',currency:'USD',basis:'fixture-tax',supplierId:null,outletId:'O'}}},references:{}}}]});
 let providerCalls=0;
 const providerOptions={domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{if(opts.method!=='GET')throw Error('Fixture read only');providerCalls++;const path=url.split('.app')[1];if(path.startsWith('/api/2026-07/products?'))return new Response(JSON.stringify({data:[row],next:null}));if(path==='/api/2.0/products/fixture-vendor')return new Response(JSON.stringify({data:row}));throw Error('Unexpected fixture path')}};
 const provider=createV10JanuaryReadProvider({transport:createLightspeedTransport({...providerOptions,mutationsAllowed:false,readRetries:0}),scope});
 let lifecycle;
 const pointer=createCatalogAlphaManifestPointer({scope,invalidateSource:()=>lifecycle.invalidate(),maxEvents:10,maxRows:10,maxNodes:1000,maxBytes:65536,maxAgeMs:60000});
 lifecycle=createCatalogAlphaLifecycle({scope,provider,readReviewedManifest:pointer.readReviewedManifest,maxRows:10,maxDetails:2,maxConcurrent:2,maxAgeMs:60000});
 if(pointer.applyEvent(freeze({verified:true,scope,sequence:1,kind:'PUBLISH',manifest:reviewed})).status!=='PUBLISHED'||(await lifecycle.refresh()).status!=='PUBLISHED')throw Error('Fixture admission failed');
 const target=(q,p)=>({...q,revision:p.revision,allowed:p.policy.targets.includes(q.target.id),restricted:false,fields:p.policy.fields,supplierIds:[],identifierKinds:p.policy.identifierKinds});
 const authority=createHcInstoreProductAuthority({enabled:true,session:identity.session,requestBound:true,sessionPermissions:true,toolScopedPermissions:true,specialOrdersSearch:true,resolveTool:req=>tools.get(req),readScope:()=>lifecycle.currentScope()?{site:ctx.site,scope:lifecycle.currentScope()}:null,readGrant:target,readQueryPolicy:(q,p)=>{const allowed=q.searchScope.identifierKinds.every(k=>p.policy.identifierKinds.includes(k))&&q.searchScope.matchFields.every(k=>p.policy.matchFields.includes(k))&&!q.searchScope.supplierScope&&!q.searchScope.manufacturerScope;return {grant:{...q,revision:p.revision,allowed,restricted:false,visibility:'FULL_QUERY'},evaluateCandidate:x=>({...target(x,p),allowed:allowed&&p.policy.targets.includes(x.target.id)})}},checkAuthorityFence:({decision})=>lifecycle.currentScope()?.revision===decision.scope.revision?'CURRENT':'UNAVAILABLE'});
 const token=req=>{const values=(req.headers.cookie??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookie+'='));return values.length===1?values[0].slice(cookie.length+1):null};
 const handler=createAlphaProtectedReadHandler({enabled:true,authority,readSessionToken:token,requireFinalAuthority:true,classifyActivity:()=>true,catalogProofIndex:lifecycle.catalogProofIndex,composition:{createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent:lifecycle.source.readCurrent,readMapping:lifecycle.source.readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:lifecycle.source.readObservation},provider:providerOptions}});
 const reply=(res,status,body,type='application/json; charset=utf-8',extra={})=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",...extra});res.end(typeof body==='string'?body:JSON.stringify(body))};
 const deny=(res,status=403)=>reply(res,status,{error:'DENIED'});
 const sessionStatus=async req=>identity.session.verify(req,token(req));
 const json=async req=>{let data='';for await(const chunk of req){data+=chunk;if(Buffer.byteLength(data)>1024)throw Error('Oversize')}return JSON.parse(data)};
 server=createServer(tls,async(req,res)=>{
 try{
  if(!origin||req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==new URL(origin).host||Object.keys(req.headers).some(k=>k==='forwarded'||k.startsWith('x-forwarded-')))return deny(res);
  const u=new URL(req.url,origin);if(u.origin!==origin||req.url.startsWith('//'))return deny(res);
  admitted.add(req);
  if(req.method==='POST'){
   if(req.headers.origin!==origin||req.headers['x-hc-action']!=='1')return deny(res);
   if(u.pathname===base+'/session/login'&&req.headers['content-type']==='application/json'){
    const input=await json(req);if(Object.keys(input??{}).sort().join(',')!=='employeeId,pin')return deny(res,400);
    if(token(req)){const prior=await identity.session.logout(req,token(req));if(prior.status!=='LOGGED_OUT'&&(await sessionStatus(req)).status==='AUTHENTICATED')return deny(res);}
    const result=await identity.session.login(req,input);
    if(result.status!=='AUTHENTICATED')return deny(res,result.status==='UNAVAILABLE'?503:401);
    return reply(res,200,{status:'AUTHENTICATED'},undefined,{'Set-Cookie':cookie+'='+result.token+'; Path=/; Secure; HttpOnly; SameSite=Strict'});
   }
   if(u.pathname===base+'/session/logout'){const result=await identity.session.logout(req,token(req));return reply(res,result.status==='LOGGED_OUT'?200:401,{status:result.status},undefined,{'Set-Cookie':cookie+'=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0'});}
   return deny(res,405);
  }
  if(req.method!=='GET')return deny(res,405);
  if(u.pathname===base+'/')return reply(res,200,html('Shared PIN sign-in','<form><label>Fictional employee ID <input name="employeeId" autocomplete="off" required></label><label>Fictional PIN <input name="pin" type="password" inputmode="numeric" autocomplete="off" required></label><button>Sign in</button></form><p id="status" role="status"></p><script src="./login.js" defer></script>'),'text/html; charset=utf-8');
  if(u.pathname===base+'/private.css')return reply(res,200,sharedPortalStylesheet,'text/css; charset=utf-8');
  if(u.pathname===base+'/login.js')return reply(res,200,loginScript,'text/javascript; charset=utf-8');
  if(u.pathname===base+'/session/status'){const result=await sessionStatus(req);return reply(res,result.status==='AUTHENTICATED'?200:401,{status:result.status});}
  if(u.pathname.startsWith(api+'/')){
    if(!/^\/(?:catalog\/(?:lookup|search|selection)|products\/[A-Za-z0-9_-]{1,100})$/.test(u.pathname.slice(api.length)))return deny(res,404);
    tools.set(req,'products');req.url=u.pathname.slice(pm.length-1)+u.search;return await handler(req,res);
  }
  const state=await sessionStatus(req);
  if(state.status!=='AUTHENTICATED')return deny(res,401);
  if(!state.permissions?.tools?.includes('products'))return deny(res);
  if(u.pathname===pm)return reply(res,200,html('Product Manager','<link rel="stylesheet" href="./assets/operational/page.css"><button id="logout" type="button">Sign out</button><p id="session-state" role="status">Shared session active</p><div id="pm"></div><script type="module" src="./mount.js"></script>'),'text/html; charset=utf-8');
  if(u.pathname===pm+'mount.js')return reply(res,200,pmScript,'text/javascript; charset=utf-8');
  if(assets.has(u.pathname))return reply(res,200,assets.get(u.pathname),u.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  return deny(res,404);
 }catch{if(!res.headersSent)deny(res,503);else res.destroy();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 origin='https://127.0.0.1:'+server.address().port;
 return Object.freeze({origin,profiles:identity.profiles,fixturePin:identity.fixturePin,withdrawEmployee:identity.withdrawEmployee,metrics:()=>({...identity.metrics(),providerCalls}),close});
 }catch(e){await close();throw e}
}
