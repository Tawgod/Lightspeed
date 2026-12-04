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
 if(calls.length===2)return [{...base,result:{sourceUrl:url,candidates:1,requiresSelection:false,identifierReviewRequired:false,identifierEvidence:[{raw:'012345678905',valid:true}],product:{name:'Kit',upc:'012345678905',cost:2}},...captured}];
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
 assert.equal(r.fields.upc,'012345678905');assert.equal(r.fields.cost,'');assert.equal(r.requiresSelection,false);assert.equal(r.authority,'LOCAL_REVIEW_ONLY');assert.equal(r.sourceUrl,undefined);
});
test('capture rejects navigation and active-tab changes',async()=>{
 for(const changes of [{first:{documentId:''}},{first:{result:url+'?changed'}},{captured:{documentId:'doc-b'}},{captured:{result:{sourceUrl:url+'?changed',product:{}}}},{after:{documentId:'doc-b'}},{current:{id:6}}]){
  const m=chromeMock(changes);await assert.rejects(captureLocalPreview(m.api,origins));
 }
});
test('destination configuration rejects unapproved and malformed inputs',()=>{
 for(const config of [undefined,null,{mode:'isolated-test',origin:'https://fixture.example',routes:{split:'/fixture'}},{mode:'isolated-test',origin:'https://lightspeed-api-production-c087.up.railway.app',routes:{split:'/fixture'}}])assert.equal(testDestination('split',config),null);
});

import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const contextSource=readFileSync(new URL('../extension/alpha-context.js',import.meta.url),'utf8');
function context(url,headings=[],message={type:'HCT_GET_CONTEXT'},sender={id:'fixture',url:'chrome-extension://fixture/alpha-popup.html'},named=[]){
 let result,listener;
 const chrome={runtime:{id:'fixture',getURL:p=>'chrome-extension://fixture/'+p,onMessage:{addListener:f=>listener=f}}};
 runInNewContext(contextSource,{chrome,location:new URL(url),URLSearchParams,document:{querySelectorAll:selector=>selector.startsWith('h1,')?headings.map(textContent=>({textContent})):named}});
 listener(message,sender,value=>{result=JSON.parse(JSON.stringify(value));});
 return result;
}
const ls='https://store.retail.lightspeed.app';
test('native context supports invoice and sale routes without losing zeros',()=>{
 assert.deepEqual(context(ls+'/sales/00012'),{saleRef:'00012',purchaseOrderId:null});
 assert.equal(context(ls+'/redirect/1.0/sales/'+saleId).saleRef,saleId);
 assert.equal(context(ls+'/webregister#/sales/00013').saleRef,'00013');
 assert.equal(context(ls+'/webregister?invoice=00014').saleRef,'00014');
 assert.equal(context(ls+'/fulfillment',['Invoice number: 00015']).saleRef,'00015');
});
test('context refuses ambiguity and keeps PO separate',()=>{
 assert.equal(context(ls+'/sales/0012?invoice=0013').saleRef,null);
 assert.equal(context(ls+'/webregister?invoice=0012&invoice=0013').saleRef,null);
 assert.equal(context(ls+'/webregister',['Invoice 0012','Invoice 0013']).saleRef,null);
 assert.deepEqual(context(ls+'/inventory/purchase-order/00042?invoice=0012'),{saleRef:null,purchaseOrderId:'00042'});
 assert.equal(context(ls+'/sales/------------------------------------').saleRef,null);
});
test('context accepts only exact popup sender and read-only message',()=>{
 assert.equal(context(ls+'/sales/0012',[],{type:'HCT_OPEN_SPLIT'}),undefined);
 assert.equal(context(ls+'/sales/0012',[],{type:'HCT_GET_CONTEXT'},{id:'other',url:'chrome-extension://fixture/alpha-popup.html'}),undefined);
 assert.equal(context(ls+'/sales/0012',[],{type:'HCT_GET_CONTEXT'},{id:'fixture',url:'chrome-extension://fixture/popup.html'}),undefined);
});

test('legacy named invoice fields preserve zeros and reject conflicting or partial observations',()=>{
 const read=(named,headings=[])=>context(ls+'/fulfillment',headings,undefined,undefined,named).saleRef;
 assert.equal(read([{value:'00017',textContent:'Invoice number'}]),'00017');
 assert.equal(read([{textContent:'Invoice #00017'},{value:'00017'}]),'00017');
 assert.equal(read([{value:'00017'},{textContent:'00018'}]),null);
 assert.equal(read([{value:'00017'}],['Invoice 00018']),null);
 assert.equal(read([{textContent:'previous order 00017'},{textContent:'1234567890123'},{value:'00019',hidden:true}]),null);
});
test('PO hash route is separate and malformed or conflicting PO hints fail closed',()=>{
 assert.deepEqual(context(ls+'/webregister?invoice=0012#/inventory/purchase-order/00042'),{saleRef:null,purchaseOrderId:'00042'});
 assert.deepEqual(context(ls+'/inventory/purchase-order/00042#/inventory/purchase-order/00043'),{saleRef:null,purchaseOrderId:null});
 assert.deepEqual(context(ls+'/inventory/purchase-order/%2Fbad?invoice=0012'),{saleRef:null,purchaseOrderId:null});
 assert.deepEqual(context(ls+'/inventory/purchase-order?invoice=0012'),{saleRef:null,purchaseOrderId:null});
});

import {openSplitOverlayShell} from '../extension/shared-ui/split-overlay-shell.mjs';
function overlayDocument(){
 const listeners=new Map();
 const doc={activeElement:null,createElement(tag){
  const node={tag,style:{},attrs:{},children:[],handlers:{},isConnected:true,
   setAttribute(k,v){this.attrs[k]=v;},append(...children){for(const c of children){c.parent=this;this.children.push(c);}},
   addEventListener(k,v){this.handlers[k]=v;},focus(){doc.activeElement=this;},
   remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
  };if(tag==='dialog'){node.open=false;node.showModal=()=>{node.open=true;};node.close=()=>{node.open=false;};}return node;
 },getElementById(id){return this.body.children.find(x=>x.id===id)||null;},
 addEventListener(k,v){listeners.set(k,v);},removeEventListener(k,v){if(listeners.get(k)===v)listeners.delete(k);}
 };
 doc.body=doc.createElement('body');doc.activeElement=doc.createElement('button');
 return {doc,listeners};
}
test('PR22 overlay shell restores focus and closes exactly once',()=>{
 const {doc,listeners}=overlayDocument();const previous=doc.activeElement;let closed=0;
 const shell=openSplitOverlayShell(doc,{onClose:()=>closed++});assert.ok(shell);
 const overlay=doc.body.children[0],panel=overlay.children[0],button=panel.children[0].children[1];
 assert.equal(overlay.tag,'dialog');assert.equal(overlay.open,true);assert.equal(overlay.attrs['aria-labelledby'],'hct-split-title');assert.equal(doc.activeElement,button);
 assert.equal(openSplitOverlayShell(doc),null);
 overlay.handlers.click({target:panel});assert.equal(closed,0);
 overlay.handlers.cancel({preventDefault(){}});shell.close();
 assert.equal(closed,1);assert.equal(doc.body.children.length,0);assert.equal(doc.activeElement,previous);assert.equal(listeners.size,0);
});
test('overlay backdrop and explicit close work without creating a frame or URL',()=>{
 const {doc}=overlayDocument();let shell=openSplitOverlayShell(doc);assert.equal(shell.content.children.length,0);
 let overlay=doc.body.children[0];overlay.handlers.click({target:overlay});assert.equal(doc.body.children.length,0);
 shell=openSplitOverlayShell(doc);overlay=doc.body.children[0];overlay.children[0].children[0].children[1].handlers.click();
 assert.equal(doc.body.children.length,0);
});

test('local capture preserves conflicting identifier evidence, never projects an ambiguous product',async()=>{
 const conflict=chromeMock({captured:{result:{sourceUrl:url,candidates:1,requiresSelection:false,identifierReviewRequired:true,identifierEvidence:[{raw:'A012345678905',valid:false}],product:{upc:'012345678905'}}}});
 const p=await captureLocalPreview(conflict.api,origins);assert.equal(p.fields.upc,'');assert.equal(p.identifierReviewRequired,true);assert.equal(p.identifierEvidence[0].raw,'A012345678905');
 const ambiguous=chromeMock({captured:{result:{sourceUrl:url,candidates:2,requiresSelection:true,identifierReviewRequired:false,identifierEvidence:[],product:{name:'Not selected'}}}});
 const a=await captureLocalPreview(ambiguous.api,origins);assert.equal(a.requiresSelection,true);assert.deepEqual(a.fields,{});
});
