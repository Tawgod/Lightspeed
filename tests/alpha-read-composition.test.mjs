import test from 'node:test';
import assert from 'node:assert/strict';
import {createAlphaReadComposition,createAlphaDomainDispatch} from '../services/lightspeed/alphaReadComposition.js';
import {createAlphaSharedReadHandler} from '../routes/alphaSharedReads.js';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
const scope={tenant:'fictional',environment:'test',location:'outlet',sourceRef:'fixture',revision:'r1'};
const authority={binding:'fixture',scope}, observedAt='2026-12-01T00:00:00.000Z';
const freeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o)}return o};
const snapshot=freeze({...scope,coverage:{CUSTOM:true,NAME:true,TARGET:true},records:[{productId:'P',variantId:null,variantVerified:true,name:'Kit',active:true,identifiers:[{kind:'CUSTOM',value:'0001',verified:true,provenance:'fixture'}]},{productId:'P',variantId:'V',variantVerified:true,name:'Kit variant',active:true,identifiers:[]}]});
async function invoke(h,url){let status,body;await h({method:'GET',url:'/api/hc/v1'+url},{writeHead(s){status=s},end(b){body=JSON.parse(b)}});return {status,body}}
function setup(patch={}){
 const paths=[], calls=[];
 const h=createAlphaReadComposition({authorize:async(_r,q)=>{calls.push(q.phase);return authority},createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent:async()=>({verified:true,snapshot,observedAt}),authorizeProjection:async()=>true,readMapping:async q=>({verified:true,...q,providerId:q.variantId?'VENDOR-V':'VENDOR-P'}),mapDomainTarget:async()=>null,admitDomain:async({raw,input,operation})=>({verified:raw.status==='OBSERVED'&&raw.data.id===(input.variantId?'VENDOR-V':'VENDOR-P'),revision:'r1',complete:true,observedAt,data:operation==='product.read'?{productId:input.id,variantId:input.variantId,name:raw.data.name}:null}),provider:{domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');paths.push(url.split('.app')[1]);return new Response(JSON.stringify({data:{id:url.split('/').at(-1),name:'Kit'}}),{status:200})}},...patch});return {h,paths,calls}
}
test('Catalog lookup, search and selection compose with Core public envelope',async()=>{const {h,paths}=setup();for(const url of ['/catalog/lookup?value=0001&kind=CUSTOM','/catalog/search?q=Kit','/catalog/selection?productId=P&variantId=V']){const r=await invoke(h,url);assert.equal(r.status,200);assert.equal(r.body.revision,'r1');assert.equal(r.body.data.scope,undefined);assert.equal(r.body.data.candidates[0].productId,'P')}assert.deepEqual(paths,[])});
test('Catalog target mapping drives exact canonical variant read',async()=>{const {h,paths,calls}=setup();const r=await invoke(h,'/products/P?variantId=V');assert.equal(r.status,200);assert.equal(r.body.data.variantId,'V');assert.equal(r.body.data.providerId,undefined);assert.deepEqual(paths,['/api/2.0/products/VENDOR-V']);assert.deepEqual(calls,['before','provider','beforeAdmission','disclose'])});
test('no fallback for absent mapping, revoked authority or held configuration',async()=>{const a=setup({readMapping:async()=>null,mapDomainTarget:async()=>{throw Error('unexpected fallback')}});assert.equal((await invoke(a.h,'/products/P?variantId=V')).status,503);assert.deepEqual(a.paths,[]);const b=setup({authorize:async(_r,q)=>q.phase==='disclose'?null:authority});assert.equal((await invoke(b.h,'/products/P?variantId=V')).status,403);for(const p of ['account','outlets','registers'])assert.equal((await invoke(b.h,'/configuration/'+p)).status,403);assert.equal(b.paths.length,1)});
test('composition rejects missing callbacks and production',()=>{assert.throws(()=>createAlphaReadComposition({}));assert.throws(()=>setup({environment:'production'}))});
test('exact projected identities and custom field values required',async()=>{for(const [url,data] of [['/configuration/outlets',[{}]],['/configuration/registers',[{registerId:'R'}]],['/products/P/custom-fields?variantId=',[{value:'x'}]],['/products/P/custom-fields?variantId=',[{definitionId:'D'}]],['/categories',[{id:'X'},{id:'X'}]]]){const h=createAlphaSharedReadHandler({authorize:async()=>authority,getLookup:async()=>null,mapTarget:async q=>({verified:true,canonicalId:q.canonicalId,variantId:q.variantId,providerId:'P',revision:'r1'}),createSources:()=>new Proxy({},{get:()=>async()=>({})}),admit:async()=>({verified:true,revision:'r1',observedAt,complete:true,data})});assert.equal((await invoke(h,url)).status,503)}});
test('final authority callback cannot alter serialized disclosure',async()=>{const {h}=setup({authorize:async(_r,q)=>{if(q.phase==='disclose'){q.projection.data.name='changed';q.projection.data.private='canary'}return authority}});const r=await invoke(h,'/products/P?variantId=V');assert.equal(r.status,200);assert.equal(r.body.data.name,'Kit');assert.equal(r.body.data.private,undefined)});

test('explicit domain dispatch rejects unknown, held, catalog-owned and accessor registrations',()=>{
 for(const op of ['configuration.account','catalog.lookup','typo','__proto__'])assert.throws(()=>createAlphaDomainDispatch({admissions:{[op]:()=>{}},mappings:{}}));
 assert.throws(()=>createAlphaDomainDispatch({admissions:{get 'product.read'(){throw Error('getter accessed')}},mappings:{}}),TypeError);
 assert.throws(()=>createAlphaDomainDispatch({admissions:{},mappings:{'product.read':()=>{}}}));
 assert.throws(()=>setup({domainAdapters:{admissions:{},mappings:{}}}));
});
test('missing registered admission blocks provider traffic after current authority',async()=>{
 const {h,paths,calls}=setup({admitDomain:undefined,mapDomainTarget:undefined,domainAdapters:{admissions:{},mappings:{}}});
 assert.equal((await invoke(h,'/products/P?variantId=V')).status,503);
 assert.equal((await invoke(h,'/customers/search?q=Kit')).status,503);
 assert.deepEqual(paths,[]);assert.deepEqual(calls,['before','before']);
 assert.equal((await invoke(h,'/catalog/lookup?value=0001&kind=CUSTOM')).status,200);
});
test('explicit product admission reuses catalog mapping and cannot be replaced after composition',async()=>{
 const admissions={'product.read':async({input})=>({verified:true,revision:'r1',complete:true,observedAt,data:{productId:input.id,variantId:input.variantId,name:'Kit'}})};
 const {h,paths}=setup({admitDomain:undefined,mapDomainTarget:undefined,domainAdapters:{admissions,mappings:{}}});
 admissions['product.read']=()=>{throw Error('replacement')};
 const r=await invoke(h,'/products/P?variantId=V');assert.equal(r.status,200);assert.equal(r.body.data.name,'Kit');assert.deepEqual(paths,['/api/2.0/products/VENDOR-V']);
});
test('missing exact customer mapping blocks filtered sale search; denial remains distinct',async()=>{
 const {h,paths}=setup({admitDomain:undefined,mapDomainTarget:undefined,domainAdapters:{admissions:{'sale.search':()=>{throw Error('unexpected')}},mappings:{}}});
 assert.equal((await invoke(h,'/sales/search?customerId=C')).status,503);assert.deepEqual(paths,[]);
 const denied=setup({authorize:async()=>null,admitDomain:undefined,mapDomainTarget:undefined,domainAdapters:{admissions:{},mappings:{}}});
 assert.equal((await invoke(denied.h,'/products/P?variantId=V')).status,403);assert.deepEqual(denied.paths,[]);
});
