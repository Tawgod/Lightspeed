// Run in a disposable combined checkout containing the exact accepted Core
// routes/alphaSharedReads.js and its dependencies. No production startup.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createAlphaSharedReadHandler} from '../routes/alphaSharedReads.js';
import {prepareSelectedSharedLabels,prepareSelectedSharedPoLabels} from '../Templates/label-shared-read.mjs';
const observedAt='2026-12-01T12:00:00.000Z';
const scope={tenant:'fictional',environment:'test',location:'fixture-outlet',sourceRef:'fixture',revision:'r1'};
const product={productId:'P01',variantId:null,name:'Fictional kit',sku:'0000123',retail:{amount:'4.9900',currency:'USD',basis:'retail'}};
const po={poId:'PO01',status:'OPEN',supplierId:'SUP1',outletId:'fixture-outlet',sourceRevision:'provider-r1',observedAt,lines:['L01','L02'].map(lineId=>({lineId,productId:'P01',variantId:null,ordered:'2',received:null,receivedState:'UNKNOWN',unit:'each'}))};
function fixture({deny,omitPrice=false}={}){
 const calls=[],phases=[];
 const handler=createAlphaSharedReadHandler({
  authorize:async(_req,q)=>{phases.push([q.operation,q.phase]);return deny?.(q)?null:{binding:'fictional-session',scope}},
  mapTarget:async q=>({verified:true,canonicalId:q.canonicalId,variantId:q.variantId,providerId:'vendor-'+q.canonicalId,revision:scope.revision}),
  getLookup:async()=>{throw Error('Not used')},
  createSources:()=>({product:async()=>({private:'canary'}),purchaseOrder:async()=>({private:'canary'})}),
  admit:async({operation})=>({verified:true,revision:scope.revision,observedAt,complete:true,data:operation==='product.read'?{...product,...(omitPrice?{retail:null}:{}),private:'canary'}:po})
 });
 const readShared=async path=>{
  calls.push(path);
  let status,body;
  await handler({method:'GET',url:path},{writeHead(s){status=s},end(b){body=JSON.parse(b)}});
  if(status!==200)throw Error(body.error?.code??'READ_UNAVAILABLE');
  return body;
 };
 return {calls,phases,readShared};
}
test('Core handler product projection reaches canonical Avery payload',async()=>{
 const f=fixture();
 const r=await prepareSelectedSharedLabels({readShared:f.readShared,selections:[{productId:'P01',variantId:null,qty:2}],settings:{startRow:10,startCol:3}});
 assert.deepEqual(r.items,[{sku:'0000123',name:'Fictional kit',price:'$4.99',qty:2,soQty:0,customerName:''}]);
 assert.equal(r.startRow,10);assert.equal(r.startCol,3);
 assert.deepEqual(f.calls,['/api/hc/v1/products/P01?variantId=']);
 assert.ok(f.phases.some(([op,phase])=>op==='product.read'&&phase==='disclose'));
});
test('Core PO projection preserves separate lines and unknown receipt is not print quantity',async()=>{
 const f=fixture();
 const r=await prepareSelectedSharedPoLabels({readShared:f.readShared,poId:'PO01',ordinaryOnlyConfirmed:true,selections:[{lineId:'L01',qty:3},{lineId:'L02',qty:1}]});
 assert.deepEqual(r.items.map(x=>x.qty),[3,1]);
 assert.deepEqual(f.calls,['/api/hc/v1/purchase-orders/PO01','/api/hc/v1/products/P01?variantId=']);
});
test('Core final disclosure denial produces no print payload or fallback',async()=>{
 const f=fixture({deny:q=>q.operation==='product.read'&&q.phase==='disclose'});
 await assert.rejects(prepareSelectedSharedLabels({readShared:f.readShared,selections:[{productId:'P01',variantId:null,qty:1}]}),/FORBIDDEN/);
 assert.equal(f.calls.length,1);
});
test('Core field withholding is not converted into zero price',async()=>{
 const f=fixture({omitPrice:true});
 await assert.rejects(prepareSelectedSharedLabels({readShared:f.readShared,selections:[{productId:'P01',variantId:null,qty:1}]}),TypeError);
 assert.equal(f.calls.length,1);
});
