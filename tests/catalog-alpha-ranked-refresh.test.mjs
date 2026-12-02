import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogEvidenceDigest,createCatalogAlphaAdmission} from '../services/lightspeed/catalogAlphaAdmission.js';
import {createCatalogAlphaRefresh} from '../services/lightspeed/catalogAlphaRefresh.js';
import {createCatalogAlphaSource} from '../services/lightspeed/catalogAlphaSource.js';
import {createCatalogAlphaLookup} from '../services/lightspeed/catalogAlphaLookup.js';
const scope={tenant:'fixture',environment:'test',location:'O',sourceRef:'source'};
const start=Date.parse('2026-12-02T00:00:00.000Z'),now=start+100,iso=t=>new Date(t).toISOString();
const coverage=Object.fromEntries(['CUSTOM','UPC','EAN','ISBN','ITF','JAN','STORE_TAG','SKU','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','NAME','TARGET'].map(k=>[k,true]));
function setup(){
 const row={id:'remote',name:'Kit',sku:'0003',product_codes:[{type:'CUSTOM',code:'0001'}],description:'raw unreviewed canary'};
 const manifest={verified:true,scope,evidenceId:'fixture-review',provenance:'independent fixture',format:'legacy',observedAt:iso(start),expiresAt:iso(start+10000),coverage,members:[{verified:true,providerId:row.id,productId:'P',variantId:null,name:'Kit',active:true,collectionDigest:catalogEvidenceDigest(row),supplementalIdentifiers:[],detail:null,matchText:{description:['Reviewed dragon'],supplierDescription:['supplier beast'],brand:[],manufacturer:[]}}]};
 let reviewed=structuredClone(manifest),collections=0,products=0,changeOnConfirm=false;
 const admission=createCatalogAlphaAdmission({scope,readCurrentEvidence:()=>reviewed,clock:()=>now,maxRows:10,maxDetails:2});
 const provider={catalog:async()=>{collections++;return {status:'OBSERVED',kind:'catalog',scope,providerId:null,observedAt:now,data:[structuredClone(row)],traversalFinished:true}},product:async()=>{products++;throw Error('not needed')}};
 const refresh=createCatalogAlphaRefresh({scope,provider,...admission,confirmCurrent:async q=>{if(changeOnConfirm)reviewed.members[0].matchText.description=['changed'];return admission.confirmCurrent(q)},maxRows:10,maxDetails:2,maxAgeMs:1000,clock:()=>now});
 const source=createCatalogAlphaSource({scope,readCurrentBundle:refresh.readCurrentBundle,maxObservationAgeMs:1000,clock:()=>now});
 const lookup=createCatalogAlphaLookup({readCurrent:source.readCurrent,authorizeProjection:async()=>true});
 return {refresh,source,lookup,manifest,set:x=>reviewed=x,change:()=>changeOnConfirm=true,calls:()=>({collections,products})};
}
test('reviewed match text survives admission and refresh, one collection and no detail prefetch',async()=>{
 const s=setup(),r=await s.refresh.refresh();assert.equal(r.status,'PUBLISHED');const q={...scope,revision:r.revision},l=await s.lookup.getLookup(q);assert.ok(l);assert.equal(l.resolve({...q,value:'0001'}).status,'EXACT_UNIQUE');
 const raw=l.searchName({...q,name:'Reviewed dragon',limit:20,matchFields:['name','description']});assert.equal(raw.status,'CANDIDATES');assert.equal(l.searchName({...q,name:'raw unreviewed canary',limit:20,matchFields:['name','description']}).status,'NO_MATCH');assert.equal(l.searchName({...q,name:'Reviewed dragon',limit:20}).status,'NO_MATCH');
 const a=await s.lookup.admit({operation:'catalog.name',input:{q:'Reviewed dragon',limit:20,matchFields:['name','description']},raw,authority:{binding:'fixture',scope:q}});assert.equal(a.data.candidates[0].productId,'P');assert.doesNotMatch(JSON.stringify(a),/Reviewed dragon|matchText/);assert.deepEqual(s.calls(),{collections:1,products:0});
 s.refresh.invalidate();assert.equal(await s.lookup.getLookup(q),null);
});
test('legacy manifest without search metadata remains valid; extended search incomplete',async()=>{
 const s=setup(),m=structuredClone(s.manifest);delete m.members[0].matchText;s.set(m);const r=await s.refresh.refresh();assert.equal(r.status,'PUBLISHED');const q={...scope,revision:r.revision},l=await s.lookup.getLookup(q);assert.equal(l.searchName({...q,name:'Kit',limit:20}).status,'CANDIDATES');assert.equal(l.searchName({...q,name:'none',limit:20,matchFields:['name','description']}).status,'INCOMPLETE');
});
test('invalid or changed reviewed metadata cannot publish',async()=>{
 const s=setup(),m=structuredClone(s.manifest);m.members[0].matchText={description:'bad'};s.set(m);assert.equal((await s.refresh.refresh()).status,'UNAVAILABLE');assert.equal(s.refresh.readCurrentBundle(scope),null);
 const t=setup();t.change();assert.equal((await t.refresh.refresh()).status,'UNAVAILABLE');assert.equal(t.refresh.readCurrentBundle(scope),null);
});
