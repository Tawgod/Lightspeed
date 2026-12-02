// Offline WEB-02 fixture build inputs. Not a provider, matcher, session or persistence service.
export const fixtureRevision='orders-web-fixture-1';
export const fixtureTime='2026-12-02T12:00:00.000Z';
const customer={customerId:'0001',name:'Fictional customer'};
const customer2={customerId:'0002',name:'Fictional customer'};
const p={productId:'0101',variantId:null,name:'Fictional Model Kit',active:true};
const v={productId:'0101',variantId:'0201',name:'Fictional Model Kit - variant',active:true};
const ranked={productId:'0102',variantId:null,name:'Fictional Miniature Kit',active:true};
const targets=[p,v,ranked];
const response=(value,coverage='COMPLETE')=>({status:200,body:{value,coverage,revision:fixtureRevision,observedAt:fixtureTime}});
const result=(status,candidates,complete=true)=>response({status,candidates,complete},complete?'COMPLETE':'INCOMPLETE');
// Fixed named fixture cases, not a local search/ranking implementation.
export async function fictionalOrdersDispatch({operation,method,input={}}){
 if(method!=='GET')return {status:423};
 if(operation==='customerSearch')return response(input.q==='same name'?[customer,customer2]:[customer]);
 if(operation==='productLookup'){
  if(input.value==='000123')return result('EXACT_UNIQUE',[p]);
  if(input.value==='000999')return result('AMBIGUOUS',[p,v]);
  if(input.value==='000456'&&input.kind==='SUPPLIER_SKU'&&input.supplierId==='0008')return result('EXACT_UNIQUE',[v]);
  if(input.value==='incomplete')return result('INCOMPLETE',[],false);
  return result('NO_MATCH',[]);
 }
 if(operation==='productSearch')return input.q==='no match'?result('NO_MATCH',[]):result('CANDIDATES',[v,ranked,p]);
 if(operation==='productSelection'||operation==='productDetail'){
  const row=targets.find(x=>x.productId===input.productId&&x.variantId===input.variantId);
  if(!row)return {status:404};
  return operation==='productSelection'?result('VERIFIED_SELECTION',[row]):response({...row,sku:'000123',description:'Fictional detail; no live provider.'});
 }
 if(['poReceipt','poDeliveries'].includes(operation)){
  if(input.id!=='0007')return {status:503};
  const source={poId:'0007',sourceRevision:operation==='poReceipt'?'fixture-po-1':'fixture-delivery-1',observedAt:fixtureTime,allocationEligible:false};
  return operation==='poReceipt'?response({...source,status:'OPEN',supplierId:'0008',outletId:'0009',lines:[{lineId:'001',productId:'0101',variantId:null,ordered:'4',received:'0',unit:'each',receivedState:'VERIFIED_ZERO'},{lineId:'002',productId:'0101',variantId:'0201',ordered:'3',received:'2',unit:'each',receivedState:'VERIFIED_POSITIVE'}]}):response({...source,deliveries:[{deliveryId:'D001',outletId:'0009',lines:[{deliveryLineId:'DL001',poLineId:'002',productId:'0101',variantId:'0201',received:'2',unit:'each',receivedState:'VERIFIED_POSITIVE'},{deliveryLineId:'DL002',poLineId:'001',productId:'0101',variantId:null,received:null,unit:'each',receivedState:'UNKNOWN'}]}]},'INCOMPLETE');
 }
 return {status:503};
}
export const reviewRows=[{id:'001',customerName:'Fictional customer',itemName:'Fictional Model Kit',sku:'000123',supplierId:'0008',supplierName:'Fictional supplier',status:'OOS',createdAt:'2026-10-24T12:00:00Z'},{id:'002',customerName:'Fictional customer',itemName:'Fictional variant',sku:'000999',supplierId:'0008',supplierName:'Fictional supplier',status:'ORDERED',createdAt:'2026-11-01T12:00:00Z'},{id:'003',customerName:'Fictional customer',itemName:'Fictional Miniature Kit',sku:'000456',supplierId:'0008',supplierName:'Fictional supplier',status:'RECEIVED',createdAt:'2026-11-20T12:00:00Z'}];
export const reviewSettings={defaults:Object.fromEntries(['PREORDER','OOS','READY_TO_ORDER','ORDERED','BACKORDERED'].map(s=>[s,{reviewDays:7,overdueDays:30}])),suppliers:{}};
