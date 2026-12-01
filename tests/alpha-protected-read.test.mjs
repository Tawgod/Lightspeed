import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createAlphaProtectedReadHandler} from '../services/lightspeed/alphaReadComposition.js';
import {createHcInstoreSession} from '../.security-source/services/security/hcInstoreSession.mjs';
import {createHcInstoreProductAuthority} from '../.security-source/services/security/hcInstoreProductAuthority.mjs';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
import {createCatalogAlphaProductProjection} from '../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';
import {createCatalogAlphaSource} from '../.catalog-source/services/lightspeed/catalogAlphaSource.js';
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const scope={tenant:'fixture',environment:'test',location:'outlet',sourceRef:'fixture',revision:'r1'};
const context={tenant:'fixture',environment:'test',site:'store',device:'terminal',audience:'tools',generation:'g1'};
const row={id:'REMOTE',name:'Kit',sku:'0003',product_codes:[{type:'UPC',code:'0001'}],private:'canary'};
const identifiers=[{kind:'UPC',value:'0001',verified:true,provenance:'fixture'},{kind:'SKU',value:'0003',verified:true,provenance:'fixture'}];
const verified=value=>({state:'VERIFIED',value});
async function fixture(){
 const records=new Map(),paths=[];let active=true,allowed=true,fieldAllowed=true,queryAllowed=true,sourceAvailable=true,revokeAtFetch=false,policyAvailable=true;
 const start=Date.now()-1000;
 const bundle=freeze({verified:true,scope,observedAt:new Date(start).toISOString(),expiresAt:new Date(start+60000).toISOString(),snapshot:{...scope,coverage:{TARGET:true,NAME:true,UPC:true,SKU:true},records:[{productId:'P',variantId:null,variantVerified:true,name:'Kit',active:true,identifiers}]},members:[{verified:true,productId:'P',variantId:null,providerId:'REMOTE',detail:{format:'legacy',row,fields:{name:verified('Kit'),sku:{...verified('0003'),source:'legacy-sku'},identifiers:verified([{kind:'UPC',value:'0001'},{kind:'SKU',value:'0003',source:'legacy-sku'}])},references:{}}}]});
 const source=createCatalogAlphaSource({scope,readCurrentBundle:async()=>sourceAvailable?bundle:null,maxObservationAgeMs:60000});
 const employee={id:'42',active:true,employeeNumber:null};
 // Synthetic dependencies only, actual owner session and authority implementations.
 const session=createHcInstoreSession({enabled:true,identity:{verifyPin:async(id,pin)=>id==='42'&&pin==='1234'?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'},checkActive:async()=>active?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'}},verifyContext:async()=>context,admitLogin:async()=>true,store:{insert:async r=>{if(records.has(r.key))return false;records.set(r.key,structuredClone(r));return true},get:async k=>structuredClone(records.get(k)??null),touch:async(k,revision,now,idleUntil)=>{const r=records.get(k);if(!r||r.revoked||r.revision!==revision||now>=r.idleUntil||now>=r.expiresAt)return false;r.revision++;r.idleUntil=idleUntil;return true},revoke:async k=>{const r=records.get(k);if(!r)return false;r.revoked=true;return true}}});
 const login=await session.login({}, {employeeId:'42',pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
 const authority=createHcInstoreProductAuthority({enabled:true,session,readScope:async()=>await source.readCurrent(scope)?{site:context.site,scope}:null,readGrant:async q=>policyAvailable?{...q,revision:'policy-1',allowed,restricted:false,fields:['productId','variantId','name','active','sku','identifiers','identifiers.kind',...(fieldAllowed?['identifiers.value']:[])],supplierIds:[],identifierKinds:['UPC','SKU']}:null,readQueryGrant:async q=>({...q,revision:'query-1',allowed:queryAllowed,restricted:false,visibility:'FULL_QUERY'})});
 const composition={createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent:source.readCurrent,readMapping:source.readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:source.readObservation},provider:{domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');paths.push(url.split('.app')[1]);if(revokeAtFetch)active=false;return new Response(JSON.stringify({data:row}),{status:200})}}};
 // Token supplied by a server-side synthetic harness, not a browser exchange.
 const handler=createAlphaProtectedReadHandler({enabled:true,authority,readSessionToken:async()=>login.token,composition});
 async function invoke(path,h=handler){let status,headers,body;await h({method:'GET',url:'/api/hc/v1'+path},{writeHead(s,x){status=s;headers=x},end(x){body=JSON.parse(x)}});return {status,headers,body}}
 return {handler,invoke,paths,session,login,authority,composition,deny:()=>allowed=false,denyField:()=>fieldAllowed=false,denyQuery:()=>queryAllowed=false,losePolicy:()=>policyAvailable=false,loseSource:()=>sourceAvailable=false,revokeAtFetch:()=>revokeAtFetch=true,logout:()=>session.logout({},login.token)};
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
 for(const path of ['/catalog/lookup?value=0001','/inventory/products/P?variantId=','/configuration/account'])assert.equal((await s.invoke(path)).status,403);assert.deepEqual(s.paths,[]);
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
