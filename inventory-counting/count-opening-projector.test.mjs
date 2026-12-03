import test from 'node:test';
import assert from 'node:assert/strict';
import {createCountOpeningProjector} from './count-opening-projector.mjs';
const tenant='test',sessionId='count-01',outletId='001',state={tenant,sessionId,outletId,revision:3,state:'open'},scope={tenant,sessionId,outletId,state,revision:4};
const result={sessionId,revision:3,items:[{productId:'0001',variantId:null,name:'Kit',counted:'2.5',entryIds:['private']},{productId:'0001',variantId:'001',name:'=formula',counted:'1'}],unresolved:[{entryId:'entry-1',identifier:'SHARED',quantity:'4',status:'AMBIGUOUS',source:{fileDigest:'private'}}]};
const consolidate=()=>result,applicationManifest=()=>{throw Error('unexpected manifest')};
const page={mode:'page',query:'',limit:2,offset:0,expectedRevision:null};
const project=(request=page,extra={})=>createCountOpeningProjector({consolidate,applicationManifest,request,...extra});
test('counted-only opening page distinguishes unknown cost and unresolved quantity',async()=>{
 const r=await project()(scope);assert.equal(r.matchedUnits,'3.500000');assert.equal(r.matchedProducts,2);assert.equal(r.knownValue,null);assert.equal(r.unknownCostProducts,2);assert.equal(r.unresolvedCount,1);assert.equal(r.rows[0].sku,null);assert.equal(r.rows[0].countedValue,null);assert.equal(r.nextOffset,2);assert.equal(r.catalogRevision,null);assert.equal(r.executable,false);assert.ok(!JSON.stringify(r).includes('private'));
 const next=await project({...page,offset:2,expectedRevision:3})(scope);assert.deepEqual(next.unresolved,[{entryId:'entry-1',identifier:'SHARED',quantity:'4',status:'AMBIGUOUS'}]);assert.equal(next.nextOffset,null);
 const filtered=await project({...page,query:'shared'})(scope);assert.equal(filtered.matchedProducts,2);assert.equal(filtered.filteredRows,1);assert.equal(filtered.rows.length,0);
});
test('full export retains existing 15 columns, blanks unavailable cost, and escapes formula text',async()=>{
 const r=await project({mode:'csv',expectedRevision:3},{exportLimits:{maxRows:3,maxBytes:10000}})(scope);
 const lines=r.csv.trimEnd().split('\r\n');assert.equal(lines.length,4);assert.equal(lines[0].split(',').length,15);assert.ok(lines[1].includes('"0001",,,"Kit","2.5",,,"open-count"'));assert.ok(lines[2].includes('"\'=formula"'));assert.ok(lines[3].includes('"AMBIGUOUS","SHARED","entry-1"'));assert.ok(!r.csv.includes('private'));
 await assert.rejects(project({mode:'csv',expectedRevision:3},{exportLimits:{maxRows:2,maxBytes:10000}})(scope),/COUNT_EXPORT_LIMIT/);
 await assert.rejects(project({mode:'csv',expectedRevision:3},{exportLimits:{maxRows:3,maxBytes:10}})(scope),/COUNT_EXPORT_LIMIT/);
});
test('stale revision and missing scope denied, frozen review requires existing manifest verification',async()=>{
 await assert.rejects(project({...page,expectedRevision:2})(scope),/COUNT_OPENING_CHANGED/);await assert.rejects(project()({...scope,outletId:'1'}));
 const frozen={...state,state:'finalized'};await assert.rejects(project()({...scope,state:frozen}),/unexpected manifest/);
 const valid=await project(page,{applicationManifest:()=>({executable:false,retryAllowed:false,manifest:{tenant,sessionId,outletId,revision:3,catalogScope:{revision:'catalog-001'}}})})({...scope,state:frozen});assert.equal(valid.catalogRevision,'catalog-001');
 assert.throws(()=>project({mode:'csv',expectedRevision:null},{exportLimits:{maxRows:3,maxBytes:1000}}));
});
