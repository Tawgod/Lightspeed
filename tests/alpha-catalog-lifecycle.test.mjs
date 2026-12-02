// Core reciprocal fixture: actual Catalog lifecycle/pointer and canonical transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createAlphaProtectedReadHandler} from '../services/lightspeed/alphaReadComposition.js';
import {createV10JanuaryReadProvider} from '../services/lightspeed/januaryReadProvider.js';
import {createLightspeedTransport} from '../services/lightspeed/client.js';
import {createCatalogAlphaLifecycle} from '../.catalog-source/services/lightspeed/catalogAlphaLifecycle.js';
import {createCatalogAlphaManifestPointer} from '../.catalog-source/services/lightspeed/catalogAlphaManifestPointer.js';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
import {createCatalogAlphaProductProjection} from '../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';
import {catalogEvidenceDigest} from '../.catalog-source/services/lightspeed/catalogAlphaAdmission.js';
const scope={tenant:'fictional',environment:'test',location:'O',sourceRef:'source'};
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const coverage=Object.fromEntries(['CUSTOM','UPC','EAN','ISBN','ITF','JAN','STORE_TAG','SKU','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','NAME','TARGET'].map(k=>[k,true]));
test('F03 ordered reviewed publication and current proof through Core native HTTP: gap, withdraw, explicit fresh revision',async()=>{
 const now=Date.now(),iso=t=>new Date(t).toISOString(),paths=[];
 const row={id:'vendor-V',name:'Kit',sku:'0003',product_codes:[{type:'UPC',code:'0001'},{type:'CUSTOM',code:'0002'}],description:'unreviewed canary',private:'canary'};
 const reviewed=freeze({verified:true,scope,evidenceId:'review-1',provenance:'fictional-reviewed-source',observedAt:iso(now-1000),expiresAt:iso(now+120000),format:'legacy',coverage,members:[{verified:true,providerId:row.id,productId:'P',variantId:'V',name:'Kit',active:true,collectionDigest:catalogEvidenceDigest(row),supplementalIdentifiers:[{kind:'SUPPLIER_SKU',value:'0004',supplierId:'S1',verified:true,provenance:'reviewed supplier'}],matchText:{description:['Reviewed dragon'],supplierDescription:['Reviewed beast'],brand:[],manufacturer:[]},detail:{verified:true,rowDigest:catalogEvidenceDigest(row),format:'legacy',fields:{name:{state:'VERIFIED',value:'Kit'},retail:{state:'VERIFIED',value:{amount:'0.00',currency:'USD',basis:'fixture-tax',supplierId:null,outletId:'O'}}},references:{}}}]});
 const providerOptions={domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');const path=url.split('.app')[1];paths.push(path);if(path.startsWith('/api/2026-07/products?'))return new Response(JSON.stringify({data:[row],next:null}));if(path==='/api/2.0/products/vendor-V')return new Response(JSON.stringify({data:row}));throw Error('Unexpected fixture path')}};
 const provider=createV10JanuaryReadProvider({transport:createLightspeedTransport({...providerOptions,mutationsAllowed:false,readRetries:0}),scope});
 let lifecycle,requests=0,withdrawAtDisclose=false,allowExtended=true;const queryInputs=[];
 const pointer=createCatalogAlphaManifestPointer({scope,invalidateSource:()=>lifecycle.invalidate(),maxEvents:10,maxRows:10,maxNodes:1000,maxBytes:65536,maxAgeMs:60000});
 lifecycle=createCatalogAlphaLifecycle({scope,provider,readReviewedManifest:pointer.readReviewedManifest,maxRows:10,maxDetails:2,maxConcurrent:2,maxAgeMs:60000});
 const event=(sequence,kind,manifest)=>freeze({verified:true,scope,sequence,kind,manifest});
 const a=event(1,'PUBLISH',reviewed),b=event(2,'WITHDRAW',null),c=event(3,'PUBLISH',freeze({...reviewed,evidenceId:'review-2'}));
 assert.equal(lifecycle.currentScope(),null);assert.equal(pointer.applyEvent(a).status,'PUBLISHED');assert.equal(lifecycle.currentScope(),null);
 assert.equal((await lifecycle.refresh()).status,'PUBLISHED');const old=lifecycle.currentScope();
 // Synthetic authority only, not a substitute for Security's permission engine.
 const authority={bindRequest(){const current=lifecycle.currentScope(),binding='fixture-'+(++requests);return {authorize:async(_req,q)=>{if(q.phase==='before'){queryInputs.push(q.input);if(!allowExtended&&(q.input.matchFields||q.operation==='catalog.lookup'&&(!q.input.kind||q.input.supplierId)))return null;}if(withdrawAtDisclose&&q.phase==='disclose'){withdrawAtDisclose=false;assert.equal(pointer.applyEvent(event(4,'WITHDRAW',null)).status,'WITHDRAWN')}return current?{binding,scope:current}:null},authorizeProjection:async()=>true,getFailure:()=>current?null:'UNAVAILABLE'}}};
 const handler=createAlphaProtectedReadHandler({enabled:true,authority,readSessionToken:()=>null,catalogProofIndex:lifecycle.catalogProofIndex,composition:{createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent:lifecycle.source.readCurrent,readMapping:lifecycle.source.readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:lifecycle.source.readObservation},provider:providerOptions}});
 const server=createServer(handler);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 try{
  const base='http://127.0.0.1:'+server.address().port+'/api/hc/v1';
  for(let i=0;i<5;i++){const r=await fetch(base+'/catalog/lookup?kind=UPC&value=0001');assert.equal(r.status,200);assert.equal((await r.json()).data.status,'EXACT_UNIQUE')}
  for(const suffix of ['catalog/lookup?value=0003','catalog/lookup?value=0001','catalog/lookup?value=0002','catalog/lookup?kind=SUPPLIER_SKU&supplierId=S1&value=0004','catalog/selection?productId=P&variantId=V']){
   const r=await fetch(base+'/'+suffix);assert.equal(r.status,200,suffix);const b=await r.json();assert.equal(b.data.candidates[0].productId,'P');assert.equal(b.data.candidates[0].variantId,'V');
  }
  for(const [q,fields] of [['Kit','name'],['Reviewed dragon','name,description'],['Reviewed beast','name,supplierDescription'],['0004','name,identifier']]){
   const r=await fetch(base+'/catalog/search?q='+encodeURIComponent(q)+'&matchFields='+encodeURIComponent(fields));assert.equal(r.status,200,q);const b=await r.json();assert.equal(b.data.status,'CANDIDATES');assert.equal(b.data.candidates[0].productId,'P');assert.doesNotMatch(JSON.stringify(b),/matchText|Reviewed dragon|Reviewed beast|score|canary/);
  }
  assert.deepEqual(queryInputs.at(-1).matchFields,['name','identifier']);
  let r=await fetch(base+'/catalog/search?q=unreviewed%20canary&matchFields=name,description');assert.equal((await r.json()).data.status,'NO_MATCH');
  for(const suffix of ['catalog/search?q=Kit&matchFields=description','catalog/search?q=Kit&matchFields=name,name','catalog/search?q=Kit&matchFields=name,secret','customers/search?q=Kit&matchFields=name'])assert.equal((await fetch(base+'/'+suffix)).status,400);
  allowExtended=false;for(const suffix of ['catalog/lookup?value=0001','catalog/lookup?kind=SUPPLIER_SKU&supplierId=S1&value=0004','catalog/search?q=dragon&matchFields=name,description'])assert.equal((await fetch(base+'/'+suffix)).status,403);allowExtended=true;
  assert.equal(paths.length,1);
  const detail=await fetch(base+'/products/P?variantId=V');assert.equal(detail.status,200);const data=await detail.json();assert.equal(data.data.retail.amount,'0.00');assert.doesNotMatch(JSON.stringify(data),/canary|vendor-V|review-1/);
  assert.deepEqual(paths,['/api/2026-07/products?page_size=1000','/api/2.0/products/vendor-V']);
  assert.equal(pointer.applyEvent(c).status,'GAP');assert.equal(lifecycle.currentScope(),null);assert.equal((await fetch(base+'/catalog/lookup?kind=UPC&value=0001')).status,503);
  assert.equal(pointer.applyEvent(b).status,'CATCHING_UP');assert.equal(pointer.applyEvent(c).status,'PUBLISHED');assert.equal(lifecycle.currentScope(),null);assert.equal((await lifecycle.refresh()).status,'PUBLISHED');assert.notEqual(lifecycle.currentScope().revision,old.revision);
  assert.equal((await fetch(base+'/products/P?variantId=V')).status,200);
  withdrawAtDisclose=true;assert.equal((await fetch(base+'/products/P?variantId=V')).status,503);assert.equal(pointer.applyEvent(c).status,'STALE');assert.equal(lifecycle.currentScope(),null);
  assert.equal(paths.filter(p=>p.includes('page_size')).length,2);assert.equal(paths.filter(p=>p==='/api/2.0/products/vendor-V').length,3);
 }finally{await new Promise(resolve=>server.close(resolve))}
});
