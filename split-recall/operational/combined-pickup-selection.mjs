// Feature-local selection model for Alpha 2 native multi-order pickup.
// No provider, persistence, credentials or writer. Owner-reviewed C5 evidence
// must supply complete line-specific capacity; aggregate sale status is not proof.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const qty=x=>Number.isSafeInteger(x)&&x>=0;
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=256;
const time=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const key=(saleId,lineId)=>JSON.stringify([saleId,lineId]);
const fail=code=>{throw Object.assign(new Error(code),{code})};
// Proposed UI-only normalized evidence contract, not a released Core schema.
// Source adapter must derive it from authorized exact C5 line observations.
export function createCombinedPickupSelection({customerId,revision,complete,orders}={}){
 if(!id(customerId)||!text(revision)||typeof complete!=='boolean'||!Array.isArray(orders)||orders.length>100)fail('INVALID_CUSTOMER_REVIEW');
 const seen=new Set(),rows=new Map(),selected=new Map();
 let coverage=complete,closed=false;
 for(const order of orders){
  if(!id(order?.saleId)||order.customerId!==customerId||seen.has(order.saleId)||!text(order.sourceRevision)||!time(order.observedAt)||typeof order.complete!=='boolean'||!Array.isArray(order.lines)||order.lines.length>500)fail('INVALID_SOURCE_ORDER');
  seen.add(order.saleId);coverage=coverage&&order.complete;
  for(const l of order.lines){
   if(!id(l?.lineId)||!id(l.productId)||!(l.variantId===null||id(l.variantId))||!id(l.outletId)||!text(l.unit)||!text(l.productName)||!['verified','unknown'].includes(l.quantityStatus)||typeof l.pickupEligible!=='boolean')fail('INVALID_SOURCE_LINE');
   const k=key(order.saleId,l.lineId);if(rows.has(k))fail('DUPLICATE_SOURCE_LINE');
   const verified=l.quantityStatus==='verified';
   if(verified&&(![l.ordered,l.fulfilled,l.outstanding].every(qty)||l.fulfilled+l.outstanding!==l.ordered))fail('INVALID_LINE_CAPACITY');
   if(!verified&&(l.outstanding!==null||l.fulfilled!==null||l.pickupEligible))fail('UNVERIFIED_LINE_CAPACITY');
   if(!verified)coverage=false;
   rows.set(k,Object.freeze({saleId:order.saleId,invoiceNumber:typeof order.invoiceNumber==='string'?order.invoiceNumber:order.saleId,sourceRevision:order.sourceRevision,observedAt:order.observedAt,lineId:l.lineId,productId:l.productId,variantId:l.variantId,outletId:l.outletId,unit:l.unit,productName:l.productName,ordered:l.ordered,fulfilled:l.fulfilled,outstanding:l.outstanding,quantityStatus:l.quantityStatus,pickupEligible:verified&&order.complete&&l.pickupEligible&&l.outstanding>0}));
  }
 }
 const active=()=>{if(closed)fail('REVIEW_WITHDRAWN')};
 function set(saleId,lineId,quantity){
  active();const k=key(saleId,lineId),r=rows.get(k);
  if(!r||!qty(quantity)||quantity>0&&(!r.pickupEligible||quantity>r.outstanding))fail('INVALID_PICKUP_SELECTION');
  if(quantity)selected.set(k,quantity);else selected.delete(k);
 }
 function view(){active();return {customerId,revision,complete:coverage,rows:[...rows.values()].filter(r=>r.outstanding!==0).map(r=>({...r,selected: selected.get(key(r.saleId,r.lineId))??0})),executionEnabled:false}}
 function selectAll(){active();for(const r of rows.values())if(r.pickupEligible)selected.set(key(r.saleId,r.lineId),r.outstanding);}
 function clear(){active();selected.clear()}
 function preview(){
  active();if(!selected.size)fail('EMPTY_PICKUP_SELECTION');
  const groups=new Map();let total=0;const outlets=new Set();
  for(const [k,quantity] of selected){const r=rows.get(k);total+=quantity;if(!Number.isSafeInteger(total))fail('INVALID_TOTAL');outlets.add(r.outletId);
   if(!groups.has(r.saleId))groups.set(r.saleId,{saleId:r.saleId,sourceRevision:r.sourceRevision,observedAt:r.observedAt,lines:[]});
   groups.get(r.saleId).lines.push({lineId:r.lineId,productId:r.productId,variantId:r.variantId,outletId:r.outletId,unit:r.unit,quantity,remaining:r.outstanding-quantity});
  }
  // No operation payload, money allocation, idempotency key or inferred grant.
  // A real writer must independently re-read and authorize each source.
  return {customerId,revision,complete:coverage,sourceCount:groups.size,selectedQuantity:total,sources:[...groups.values()],untouchedSaleIds:[...seen].filter(s=>!groups.has(s)),requiresOutletReview:outlets.size!==1,executionEnabled:false};
 }
 return Object.freeze({view,set,selectAll,clear,preview,destroy(){closed=true;selected.clear();rows.clear();seen.clear()}});
}
