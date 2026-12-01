import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatalogAlphaLookup} from '../services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../services/lightspeed/catalogAlphaTargetMapping.js';
const scope={tenant:'fictional',environment:'test',location:'outlet',sourceRef:'fixture',revision:'r1'};
const freeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o)}return o};
const snapshot=freeze({...scope,coverage:{TARGET:true},records:[{productId:'P',variantId:null,variantVerified:true,name:'Parent',active:true,identifiers:[]},{productId:'P',variantId:'V',variantVerified:true,name:'Variant',active:false,identifiers:[]}]});
const request={operation:'product.read',canonicalId:'P',variantId:null,authority:{binding:'fixture',scope}};
function setup(){let evidence={verified:true,snapshot,observedAt:'2026-12-01T00:00:00.000Z'},calls=0,change=m=>m;
 const a=createCatalogAlphaLookup({readCurrent:async()=>evidence,authorizeProjection:async()=>false});
 const map=createCatalogAlphaTargetMapping({getLookup:a.getLookup,readMapping:async q=>{calls++;return change({verified:true,...q,providerId:q.variantId===null?'vendor-parent':'vendor-member'})}});
 return {map,calls:()=>calls,change:f=>change=f,lose:()=>evidence=null};}
test('exact member mapping for all three Core operations',async()=>{const s=setup();for(const operation of ['product.read','inventory.read','catalog.productCustomFields']){assert.deepEqual(await s.map({...request,operation}),{verified:true,canonicalId:'P',variantId:null,providerId:'vendor-parent',revision:'r1'});assert.equal((await s.map({...request,operation,variantId:'V'})).providerId,'vendor-member')}assert.equal(s.calls(),6)});
test('missing, foreign, unverified or production target cannot reach mapping reader',async()=>{const s=setup();for(const r of [{...request,variantId:undefined},{...request,variantId:'missing'},{...request,canonicalId:'other'},{...request,operation:'sale.read'},{...request,authority:{binding:'fixture',scope:{...scope,environment:'production'}}},{...request,authority:{binding:'fixture',scope:{...scope,revision:'r2'}}}])assert.equal(await s.map(r),null);assert.equal(s.calls(),0)});
test('reject wrong mapping pair, scope, provider ID and missing verification',async()=>{const s=setup();for(const patch of [{verified:false},{canonicalId:'other'},{variantId:'V'},{providerId:'bad/id'},{scope:{...scope,revision:'r2'}},{scope:{...scope,tenant:'other'}}]){s.change(m=>({...m,...patch}));assert.equal(await s.map(request),null)}});
test('source lost during mapping prevents returning provider ID',async()=>{const s=setup();s.change(m=>{s.lose();return m});assert.equal(await s.map(request),null);assert.equal(s.calls(),1)});
test('missing mapping and thrown reader fail closed',async()=>{const s=setup();s.change(()=>null);assert.equal(await s.map(request),null);s.change(()=>{throw Error('fixture')});assert.equal(await s.map(request),null)});
