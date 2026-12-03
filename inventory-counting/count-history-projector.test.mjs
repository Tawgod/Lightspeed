import test from 'node:test';
import assert from 'node:assert/strict';
import {createCountHistoryProjector} from './count-history-projector.mjs';
const entry=(n,extra={})=>({entryId:'entry-'+n,revision:2,original:{identifier:'000'+n,selection:null,actorId:'007',source:{sourceId:'sheet-A',kind:'csv',fileDigest:'secret-digest'},observedAt:'private'},current:{quantity:'2',removed:false,resolution:{status:'EXACT_UNIQUE',productId:'0001',variantId:null,name:'Kit',sourceRef:'internal-proof'}},corrections:[{reason:'private-audit'}],...extra});
const state={tenant:'test',outletId:'001',sessionId:'count-01',revision:4,state:'open',entries:[entry(1),entry(2),entry(3)],audit:['private'],receipts:['private']};
const scope={tenant:state.tenant,outletId:state.outletId,sessionId:state.sessionId,state,revision:5};
const page={query:'',limit:2,offset:0,expectedRevision:null};
const history=(s,{query,limit,offset})=>({revision:s.revision,entries:s.entries.slice().reverse().filter(e=>e.original.identifier.includes(query)).slice(offset,offset+limit)});
const project=(p=page,h=history)=>createCountHistoryProjector({history:h,page:p});
test('bounded history page preserves exact entry/actor/product IDs and removes internal evidence',async()=>{
 const data=await project()(scope);assert.equal(data.nextOffset,2);assert.deepEqual(data.entries.map(e=>e.entryId),['entry-3','entry-2']);assert.equal(data.entries[0].identifier,'0003');assert.equal(data.entries[0].actorId,'007');assert.equal(data.entries[0].resolution.productId,'0001');
 const wire=JSON.stringify(data);for(const key of ['fileDigest','secret-digest','sourceRef','internal-proof','corrections','audit','receipts','observedAt'])assert.ok(!wire.includes(key),key);
 assert.equal(data.revision,4);assert.deepEqual((await project({...page,offset:2,expectedRevision:4})(scope)).entries.map(e=>e.entryId),['entry-1']);
});
test('query and removed/ambiguous rows preserve explicit status and candidate pairs',async()=>{
 const e=entry(2);e.current.removed=true;e.current.resolution={status:'AMBIGUOUS',candidates:[{productId:'001',variantId:null,private:'hidden'},{productId:'001',variantId:'01'}]};
 const data=await project({...page,query:'0002'})({...scope,state:{...state,entries:[e]}});assert.equal(data.nextOffset,null);assert.equal(data.entries[0].removed,true);assert.deepEqual(data.entries[0].resolution,{status:'AMBIGUOUS',candidates:[{productId:'001',variantId:null},{productId:'001',variantId:'01'}]});
});
test('changed revision or foreign scope fails before history lookup',async()=>{
 let calls=0;const p=project({...page,offset:2,expectedRevision:3},(...args)=>{calls++;return history(...args)});
 await assert.rejects(p(scope),/COUNT_HISTORY_CHANGED/);for(const wrong of [{tenant:'wrong'},{outletId:'1'},{sessionId:'other'},{revision:4}])await assert.rejects(p({...scope,...wrong}),/COUNT_HISTORY_UNAVAILABLE/);assert.equal(calls,0);
});
test('invalid page, partial history and malformed entry are denied',async()=>{
 for(const p of [{...page,limit:101},{...page,offset:1},{...page,expectedRevision:-1},{...page,actorId:'007'}])assert.throws(()=>project(p),/COUNT_HISTORY_UNAVAILABLE/);
 await assert.rejects(project(page,()=>({revision:3,entries:[]}))(scope));await assert.rejects(project(page,()=>({revision:4,entries:[entry(1,{current:{}})]}))(scope));
});
