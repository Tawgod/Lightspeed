import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatalogAlphaLookup} from '../services/lightspeed/catalogAlphaLookup.js';
const scope={tenant:'fixture',environment:'test',location:'O',sourceRef:'source',revision:'r1'};
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const snapshot=freeze({...scope,coverage:{NAME:true,TARGET:true},records:[{productId:'P',variantId:null,variantVerified:true,name:'Kit',active:true,identifiers:[],matchText:{description:['Frost dragon']}}]});
const authority={binding:'fixture',scope},input={q:'Frost dragon',limit:20,matchFields:['name','description']};
test('same ranked resolver, explicit search field authority and exact recomputation',async()=>{
 let current=snapshot,seen=[];const readCurrent=async()=>current?{verified:true,snapshot:current,observedAt:'2026-12-02T00:00:00.000Z'}:null;
 const a=createCatalogAlphaLookup({readCurrent,authorizeProjection:async x=>{seen.push(x);return x.input.matchFields?.includes('description')===true}}),b=createCatalogAlphaLookup({readCurrent,authorizeProjection:async()=>false});
 const l=await a.getLookup(scope);assert.equal(l,await b.getLookup(scope));
 const raw=l.searchName({...scope,name:input.q,limit:input.limit,matchFields:input.matchFields});assert.equal(raw.status,'CANDIDATES');
 const q={operation:'catalog.name',input,raw,authority};const result=await a.admit(q);assert.equal(result.data.candidates[0].productId,'P');assert.deepEqual(seen[0].input.matchFields,input.matchFields);assert.doesNotMatch(JSON.stringify(result),/Frost dragon|matchText/);
 assert.equal(await b.admit(q),null);assert.equal(await a.admit({...q,input:{q:input.q,limit:20}}),null);
 assert.equal(await a.admit({...q,raw:{...raw,candidates:[]}}),null);
 const c=createCatalogAlphaLookup({readCurrent,authorizeProjection:async()=>{current=null;return true}});assert.equal(await c.admit(q),null);assert.equal(await a.getLookup(scope),null);
});
