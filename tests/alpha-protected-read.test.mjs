import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createAlphaProtectedReadHandler} from '../services/lightspeed/alphaReadComposition.js';
import {createHcInstoreSession} from '../.security-source/services/security/hcInstoreSession.mjs';
import {createHcInstoreProductAuthority} from '../.security-source/services/security/hcInstoreProductAuthority.mjs';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
import {createCatalogAlphaProductProjection} from '../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';
import {createInventoryAlphaProjection} from '../.inventory-source/services/lightspeed/inventoryAlphaProjection.js';
import {createCatalogAlphaOnDemand} from '../.catalog-source/services/lightspeed/catalogAlphaOnDemand.js';
import {catalogEvidenceDigest} from '../.catalog-source/services/lightspeed/catalogAlphaAdmission.js';
import {createCatalogAlphaSource} from '../.catalog-source/services/lightspeed/catalogAlphaSource.js';
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const scope={tenant:'fixture',environment:'test',location:'outlet',sourceRef:'fixture',revision:'r1'};
const context={tenant:'fixture',environment:'test',site:'store',device:'terminal',audience:'tools',generation:'g1'};
const row={id:'REMOTE',name:'Kit',sku:'0003',product_codes:[{type:'UPC',code:'0001'}],private:'canary'};
const identifiers=[{kind:'UPC',value:'0001',verified:true,provenance:'fixture'},{kind:'SKU',value:'0003',verified:true,provenance:'fixture'}];
const verified=value=>({state:'VERIFIED',value});
async function fixture({inventory=false,onDemand=false}={}){
 const records=new Map(),paths=[],counts={pin:0,identity:0,productPolicy:0,queryPolicy:0,inventoryPolicy:0,inventoryEvidence:0,inventoryObservation:0,detailProof:0};let active=true,allowed=true,fieldAllowed=true,queryAllowed=true,sourceAvailable=true,revokeAtFetch=false,policyAvailable=true,inventoryAllowed=true,inventoryState='VERIFIED',evidenceChanged=false,proofAvailable=true,inventoryTime=null;
 const start=Date.now()-1000;
 const bundle=freeze({verified:true,scope,observedAt:new Date(start).toISOString(),expiresAt:new Date(start+60000).toISOString(),snapshot:{...scope,coverage:{TARGET:true,NAME:true,UPC:true,SKU:true},records:[{productId:'P',variantId:null,variantVerified:true,name:'Kit',active:true,identifiers}]},members:[{verified:true,productId:'P',variantId:null,providerId:'REMOTE',detail:onDemand?null:{format:'legacy',row,fields:{name:verified('Kit'),sku:{...verified('0003'),source:'legacy-sku'},identifiers:verified([{kind:'UPC',value:'0001'},{kind:'SKU',value:'0003',source:'legacy-sku'}])},references:{}}}]});
 const source=createCatalogAlphaSource({scope,readCurrentBundle:async()=>sourceAvailable?bundle:null,maxObservationAgeMs:60000});
 const employee={id:'42',active:true,employeeNumber:null};
 // Synthetic dependencies only, actual owner session and authority implementations.
 const session=createHcInstoreSession({enabled:true,identity:{verifyPin:async(id,pin)=>{counts.pin++;return id==='42'&&pin==='1234'?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'}},checkActive:async()=>{counts.identity++;return active?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'}}},verifyContext:async()=>context,admitLogin:async()=>true,store:{insert:async r=>{if(records.has(r.key))return false;records.set(r.key,structuredClone(r));return true},get:async k=>structuredClone(records.get(k)??null),touch:async(k,revision,now,idleUntil)=>{const r=records.get(k);if(!r||r.revoked||r.revision!==revision||now>=r.idleUntil||now>=r.expiresAt)return false;r.revision++;r.idleUntil=idleUntil;return true},revoke:async k=>{const r=records.get(k);if(!r)return false;r.revoked=true;return true}}});
 const login=await session.login({}, {employeeId:'42',pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
 const inventoryRow={product_id:'REMOTE',outlets:[{id:'provider-outlet',current_inventory_level:'0.000'},{id:'OTHER',current_inventory_level:'99',private:'canary'}]};
 const asOf=new Date(start).toISOString(),expiresAt=new Date(start+60000).toISOString();
 const data=()=>({productId:'P',variantId:null,outletId:'outlet',quantity:inventoryState==='VERIFIED'?'0.000':null,unit:inventoryState==='VERIFIED'?'each':null,asOf:inventoryState==='VERIFIED'?asOf:null});
 const readInventoryObservation=async q=>{
  counts.inventoryObservation++;if(q.productId!=='P'||q.variantId!==null||q.providerId!=='REMOTE'||q.outletId!=='outlet')return null;
  // Fixture knows the admitted source row independently; capture only observation identity.
  inventoryTime=q.observedAt;const {revision,...base}=scope;const p=data();
  return {verified:true,evidenceId:'inventory-fixture',sourceRevision:evidenceChanged?'changed':'stock-r1',scope,productId:'P',variantId:null,outletId:'outlet',providerId:'REMOTE',providerOutletId:'provider-outlet',observedAt:inventoryTime,raw:{status:'OBSERVED',kind:'inventory',scope:base,providerId:'REMOTE',observedAt:Date.parse(inventoryTime),data:inventoryRow},format:'outlets-v1',quantityState:inventoryState,outletCoverage:true,quantity:p.quantity,unit:p.unit,asOf:p.asOf,expiresAt};
 };
 const readInventoryEvidence=async()=>{counts.inventoryEvidence++;if(!inventoryTime)return null;return {verified:true,scope,projection:{revision:scope.revision,complete:inventoryState==='VERIFIED',observedAt:inventoryTime,data:evidenceChanged?{...data(),quantity:'99'}:data()}}};
 const detailReader=onDemand?createCatalogAlphaOnDemand({source,readDetailProof:async()=>{counts.detailProof++;return proofAvailable?{verified:true,scope,productId:'P',variantId:null,providerId:'REMOTE',evidenceId:'detail-proof-fixture',observedAt:asOf,expiresAt,rowDigest:catalogEvidenceDigest(row),format:'legacy',fields:{name:verified('Kit'),sku:{...verified('0003'),source:'legacy-sku'},identifiers:verified([{kind:'UPC',value:'0001'},{kind:'SKU',value:'0003',source:'legacy-sku'}])},references:{}}:null},maxRows:10,maxConcurrent:2,maxObservationAgeMs:60000}):source.readObservation;
 const authority=createHcInstoreProductAuthority({enabled:true,session,readScope:async()=>await source.readCurrent(scope)?{site:context.site,scope}:null,readGrant:async q=>{counts.productPolicy++;return policyAvailable?{...q,revision:'policy-1',allowed,restricted:false,fields:['productId','variantId','name','active','sku','identifiers','identifiers.kind',...(fieldAllowed?['identifiers.value']:[])],supplierIds:[],identifierKinds:['UPC','SKU']}:null},readQueryGrant:async q=>{counts.queryPolicy++;return {...q,revision:'query-1',allowed:queryAllowed,restricted:false,visibility:'FULL_QUERY'}},...(inventory?{readInventoryScope:async()=>await source.readCurrent(scope)?{site:context.site,scope}:null,readInventoryGrant:async q=>{counts.inventoryPolicy++;return {...q,revision:'inventory-policy',allowed:inventoryAllowed,restricted:false,fields:['productId','variantId','outletId','quantity','unit','asOf']}},readInventoryEvidence}:{})});
 const composition={createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent:source.readCurrent,readMapping:source.readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:detailReader},...(inventory?{inventoryProjection:{createInventoryAlphaProjection,readObservation:readInventoryObservation,maxObservationAgeMs:60000,maxEffectiveAgeMs:60000}}:{}),provider:{domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');paths.push(url.split('.app')[1]);if(revokeAtFetch)active=false;return new Response(JSON.stringify({data:url.includes('/inventory/')?inventoryRow:row}),{status:200})}}};
 // Token supplied by a server-side synthetic harness, not a browser exchange.
 const handler=createAlphaProtectedReadHandler({enabled:true,authority,readSessionToken:async()=>login.token,composition});
 async function invoke(path,h=handler){let status,headers,body;await h({method:'GET',url:'/api/hc/v1'+path},{writeHead(s,x){status=s;headers=x},end(x){body=JSON.parse(x)}});return {status,headers,body}}
 return {handler,invoke,paths,counts,session,login,authority,composition,denyInventory:()=>inventoryAllowed=false,unknownInventory:()=>inventoryState='UNKNOWN',changeEvidence:()=>evidenceChanged=true,loseProof:()=>proofAvailable=false,deny:()=>allowed=false,denyField:()=>fieldAllowed=false,denyQuery:()=>queryAllowed=false,losePolicy:()=>policyAvailable=false,loseSource:()=>sourceAvailable=false,revokeAtFetch:()=>revokeAtFetch=true,logout:()=>session.logout({},login.token)};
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
test('F01 measurement baseline: ten sequential scans, detail reads and inventory reads on one session',async t=>{
 const s=await fixture({inventory:true});
 for(const [kind,path] of [['scan','/catalog/lookup?kind=UPC&value=0001'],['product','/products/P?variantId='],['inventory','/inventory/products/P?variantId=']]){
  const before={...s.counts},providers=s.paths.length,start=performance.now();
  for(let i=0;i<10;i++)assert.equal((await s.invoke(path)).status,200);
  const delta=Object.fromEntries(Object.keys(before).map(k=>[k,s.counts[k]-before[k]]));delta.provider=s.paths.length-providers;
  t.diagnostic('F01_BASELINE '+JSON.stringify({kind,requests:10,...delta,elapsedMs:Number((performance.now()-start).toFixed(3))}));
  assert.equal(delta.pin,0);assert.equal(delta.provider,kind==='scan'?0:10);
 }
 assert.equal(s.counts.pin,1);
});
