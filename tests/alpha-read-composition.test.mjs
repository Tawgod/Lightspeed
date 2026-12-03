import test from 'node:test';
import assert from 'node:assert/strict';
import {createAlphaReadComposition,createAlphaDomainDispatch} from '../services/lightspeed/alphaReadComposition.js';
import {createAlphaSharedReadHandler} from '../routes/alphaSharedReads.js';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaProductProjection} from '../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';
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

function productSetup({variantId='V',changeEvidence,projectionAllowed=true,denyPhase,changeMapping=false}={}){
 const providerId=variantId===null?'VENDOR-P':'VENDOR-V',paths=[],phases=[],projections=[];let mappings=0,reads=0;
 const row={id:providerId,name:'Kit',sku:'0003',product_codes:[{type:'UPC',code:'0001'},{type:'UPC',code:'0002'},{type:'CUSTOM',code:'0003'}],private:'canary'};
 const verified=value=>({state:'VERIFIED',value});
 const money=(amount,supplierId=null,outletId=null)=>({amount,currency:'USD',basis:'fixture',supplierId,outletId});
 const readObservation=async q=>{
   ++reads;
   // Fictional independently specified row and exact identity; only the provider observation time is dynamic.
   if(q.productId!=='P'||q.variantId!==variantId||q.providerId!==providerId)return null;
   assert.deepEqual(q.raw.data,row);
   const {revision,...rawScope}=scope;
   const e={verified:true,scope:{...scope},productId:'P',variantId,providerId,raw:{status:'OBSERVED',kind:'product',scope:rawScope,providerId,observedAt:q.raw.observedAt,data:structuredClone(row)},observedAt:new Date(q.raw.observedAt).toISOString(),format:'legacy',references:{categories:['C'],brands:[],tags:['T'],suppliers:['S']},fields:{name:verified('Kit'),sku:{...verified('0003'),source:'legacy-sku'},description:verified('Line\nTwo'),retail:verified(money('0.00',null,scope.location)),wholesale:verified(money('1.2300')),categoryId:verified('C'),brandId:verified(null),tagIds:verified(['T']),supplierLinks:verified([{productId:'P',variantId,supplierId:'S',codeState:'VERIFIED',supplierCode:'0004',costState:'VERIFIED',cost:money('2.00','S')}]),identifiers:verified([{kind:'UPC',value:'0001'},{kind:'UPC',value:'0002'},{kind:'CUSTOM',value:'0003'},{kind:'SKU',value:'0003',source:'legacy-sku'}])}};
   changeEvidence?.(e,reads);return e;
 };
 const h=createAlphaReadComposition({authorize:async(_req,q)=>{phases.push(q.phase);return q.phase===denyPhase?null:authority},createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent:async()=>({verified:true,snapshot,observedAt}),readMapping:async q=>{++mappings;return {verified:true,...q,providerId:changeMapping&&mappings>1?'OTHER':providerId}},authorizeProjection:async q=>{projections.push(q);return projectionAllowed},domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation},provider:{domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');paths.push(url.split('.app')[1]);return new Response(JSON.stringify({data:row}),{status:200})}}});
 return {h,paths,phases,projections,reads:()=>reads};
}
test('actual Catalog product admission composes with canonical transport, mapping and public projection',async()=>{
 for(const variantId of ['V',null]){
  const s=productSetup({variantId});const r=await invoke(s.h,'/products/P?variantId='+(variantId??''));assert.equal(r.status,200);assert.equal(r.body.complete,true);assert.equal(r.body.data.variantId,variantId);assert.equal(r.body.data.sku,'0003');assert.equal(r.body.data.retail.amount,'0.00');assert.equal(r.body.data.wholesale.amount,'1.2300');assert.equal(r.body.data.supplierLinks[0].cost.amount,'2.00');assert.deepEqual(r.body.data.identifiers.map(i=>i.value),['0001','0002','0003','0003']);assert.doesNotMatch(JSON.stringify(r.body),/canary|VENDOR-|sourceRef|fixture-session/);assert.deepEqual(s.paths,['/api/2.0/products/'+(variantId===null?'VENDOR-P':'VENDOR-V')]);assert.equal(s.reads(),2);assert.deepEqual(s.phases,['before','provider','beforeAdmission','disclose']);assert.equal(s.projections.length,1);
 }
});
test('actual Catalog admission preserves unknown and redacted data without invented zero',async()=>{
 const s=productSetup({changeEvidence:e=>{e.fields.retail={state:'UNKNOWN'};e.fields.wholesale={state:'REDACTED'};e.fields.identifiers.value.push({kind:'SUPPLIER_SKU',value:'0004',supplierId:'S'})}});
 const r=await invoke(s.h,'/products/P?variantId=V');assert.equal(r.status,200);assert.equal(r.body.complete,false);assert.equal(r.body.data.retail,null);assert.ok(!Object.hasOwn(r.body.data,'wholesale'));assert.ok(!r.body.data.identifiers.some(i=>i.kind==='SUPPLIER_SKU'));
});
test('actual Catalog admission rejects stale, conflicting and changed source evidence',async()=>{
 for(const changeEvidence of [e=>{e.scope.revision='r2'},e=>{e.raw.data.name='other'},(e,n)=>{if(n>1)e.fields.name.value='changed'},e=>{e.fields.identifiers.value[0].value='1'}]){
  const s=productSetup({changeEvidence});const r=await invoke(s.h,'/products/P?variantId=V');assert.equal(r.status,503);assert.equal(r.body.data,undefined);
 }
 const s=productSetup({changeMapping:true});assert.equal((await invoke(s.h,'/products/P?variantId=V')).status,503);
});
test('actual Catalog admission denies projection and Core rechecks authority before retrieval/disclosure',async()=>{
 for(const phase of ['before','provider','beforeAdmission','disclose']){
  const s=productSetup({denyPhase:phase});const r=await invoke(s.h,'/products/P?variantId=V');assert.equal(r.status,403);assert.equal(r.body.data,undefined);assert.equal(s.paths.length,['before','provider'].includes(phase)?0:1);
 }
 const s=productSetup({projectionAllowed:false});const r=await invoke(s.h,'/products/P?variantId=V');assert.equal(r.status,503);assert.equal(r.body.data,undefined);
});
test('Catalog product construction disallows competing admission and missing evidence reader',()=>{
 const base={admitDomain:undefined,mapDomainTarget:undefined,domainAdapters:{admissions:{},mappings:{}}};
 assert.throws(()=>setup({...base,catalogProduct:{createCatalogAlphaProductProjection}}));
 assert.throws(()=>setup({...base,domainAdapters:{admissions:{'product.read':()=>{}},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:()=>null}}));
});
