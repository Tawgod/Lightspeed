import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegisterMessageReview,nativeRegisterPreview} from '../extension/shared-ui/register-message-review.mjs';
import {captureLocalPreview,eligibleSupplierUrl} from '../extension/alpha-capture.mjs';
import {testDestination} from '../extension/shared-ui/isolated-test-config.mjs';

const origin='https://fixture.example', saleId='12345678-1234-1234-1234-123456789abc',frameSource={},operationId='fixture-op';
const opts={origin,frameSource,operationId,verifiedSaleId:saleId};
const event={origin,source:frameSource,data:{type:'HCT_PICKUP_TO_REGISTER',operationId,saleId}};
test('completion review requires exact frame, origin, operation and destination',()=>{
 const r=createRegisterMessageReview(opts);
 for(const e of [{...event,origin:'https://other.example'},{...event,source:{}},{...event,data:{...event.data,operationId:'stale'}},{...event,data:{...event.data,saleId:'0001'}},{...event,data:{...event.data,type:'HCT_OPEN_SPLIT'}},{...event,data:null}])assert.equal(r.review(e),null);
 assert.deepEqual(r.review(event),{type:event.data.type,saleId,operationId,executionEnabled:false});
 assert.equal(r.review(event),null);
});
test('close and malformed origin prevent review',()=>{
 const r=createRegisterMessageReview(opts);r.close();assert.equal(r.review(event),null);
 for(const origin of ['http://fixture.example','https://fixture.example/path','https://user@fixture.example','garbage'])assert.equal(createRegisterMessageReview({...opts,origin}).review({...event,origin}),null);
});
test('native Register destination is preview only and exact',()=>{
 assert.equal(nativeRegisterPreview('https://store.retail.lightspeed.app',saleId),'https://store.retail.lightspeed.app/redirect/1.0/sales/'+saleId+'?platform=web');
 for(const o of ['http://store.retail.lightspeed.app','https://store.retail.lightspeed.app.evil.example','https://store.retail.lightspeed.app:444','https://store.retail.lightspeed.app/path'])assert.equal(nativeRegisterPreview(o,saleId),null);
 for(const id of ['0012','../test',saleId+' '])assert.equal(nativeRegisterPreview('https://store.retail.lightspeed.app',id),null);
});
const url='https://supplier.example/product',origins=['https://supplier.example'];
function chromeMock({first={},captured={},after={},current={}}={}){
 let calls=[],queries=0;
 const tab={id:5,url};
 const api={tabs:{query:async()=>[queries++?{...tab,...current}:tab]},scripting:{executeScript:async request=>{
 calls.push(request);
 const base={frameId:0,documentId:'doc-a',result:url};
 if(calls.length===1)return [{...base,...first}];
 if(calls.length===2)return [{...base,result:{sourceUrl:url,product:{name:'Kit',upc:'000123',cost:2}},...captured}];
 return [{...base,...after}];
 }}};
 return {api,calls};
}
test('supplier default deny and exact origin matching',async()=>{
 assert.equal(eligibleSupplierUrl(url),false);
 assert.equal(eligibleSupplierUrl(url,origins),true);
 for(const u of ['https://supplier.example.evil.test','https://user:secret@supplier.example','http://supplier.example','https://store.retail.lightspeed.app','https://service.up.railway.app','invalid'])assert.equal(eligibleSupplierUrl(u,origins),false);
 const m=chromeMock();await assert.rejects(captureLocalPreview(m.api));assert.equal(m.calls.length,0);
});
test('capture binds document and preserves minimal literal projection',async()=>{
 const m=chromeMock();const r=await captureLocalPreview(m.api,origins);
 assert.deepEqual(m.calls[0].target,{tabId:5,frameIds:[0]});
 assert.deepEqual(m.calls[1].target,{tabId:5,documentIds:['doc-a']});
 assert.deepEqual(m.calls[2].target,{tabId:5,frameIds:[0]});
 assert.equal(r.fields.upc,'000123');assert.equal(r.fields.cost,'');assert.equal(r.requiresSelection,false);
});
test('capture rejects navigation and active-tab changes',async()=>{
 for(const changes of [{first:{documentId:''}},{first:{result:url+'?changed'}},{captured:{documentId:'doc-b'}},{captured:{result:{sourceUrl:url+'?changed',product:{}}}},{after:{documentId:'doc-b'}},{current:{id:6}}]){
  const m=chromeMock(changes);await assert.rejects(captureLocalPreview(m.api,origins));
 }
});
test('destination configuration rejects unapproved and malformed inputs',()=>{
 for(const config of [undefined,null,{mode:'isolated-test',origin:'https://fixture.example',routes:{split:'/fixture'}},{mode:'isolated-test',origin:'https://lightspeed-api-production-c087.up.railway.app',routes:{split:'/fixture'}}])assert.equal(testDestination('split',config),null);
});
