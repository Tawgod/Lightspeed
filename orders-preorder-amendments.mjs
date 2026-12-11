// Adapt the existing request/queue model without replacing customer or order identity.
// Host must lock request, product, cutoff, allocation and audit/receipt in one
// transaction. These plans do not authorize a write.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const qty=x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647;
const fail=x=>{throw Error(x)};
function validate(r){
 if(!r||![r.id,r.customerId,r.productId,r.revision].every(id)||!utc(r.cutoff)||!['REQUESTED','ALLOCATED','READY'].includes(r.status)||!qty(r.quantity)||!qty(r.limit)||r.quantity>r.limit||!Array.isArray(r.tranches)||!r.tranches.length)fail('REQUEST_EVIDENCE_REQUIRED');
 const seen=new Set();let total=0;for(const t of r.tranches){if(!t||!id(t.id)||seen.has(t.id)||!utc(t.requestedAt)||!qty(t.quantity)||!qty(t.committed)||t.committed>t.quantity)fail('INVALID_QUANTITY_HISTORY');seen.add(t.id);total+=t.quantity}
 if(total!==r.quantity)fail('QUANTITY_HISTORY_MISMATCH');
}
export function planPreorderIncrease({request,quantity,actor,requestId,now,complete}={}){
 if(complete!==true||!id(actor)||!id(requestId)||!utc(now))fail('CURRENT_AUTHORIZED_EVIDENCE_REQUIRED');validate(request);
 if(!qty(quantity)||quantity<=request.quantity||quantity>request.limit||request.tranches.some(t=>t.id===requestId||Date.parse(t.requestedAt)>Date.parse(now)))fail('INVALID_INCREASE');
 return {requestId,actor,expectedRevision:request.revision,preorderRequestId:request.id,before:request.quantity,after:quantity,tranche:{id:requestId,quantity:quantity-request.quantity,committed:0,requestedAt:now,late:Date.parse(now)>=Date.parse(request.cutoff)},requiresAtomicAppend:true,writeAllowed:false};
}
// Legacy queue/fair-share/manual allocator supplied by existing owner.
// Two eligibility passes preserve original cutoff priority; fair-share must
// carry customer totals across passes and not treat each tranche as a customer.
export function preorderAllocationTiers({requests,productId,complete}={}){
 if(complete!==true||!id(productId)||!Array.isArray(requests))fail('COMPLETE_REQUESTS_REQUIRED');
 const seen=new Set(),onTime=[],late=[];let cutoff=null;
 for(const r of requests){validate(r);if(r.productId!==productId||seen.has(r.id)||cutoff!==null&&cutoff!==r.cutoff)fail('REQUEST_SCOPE_CONFLICT');seen.add(r.id);cutoff=r.cutoff;
 for(const t of r.tranches){const remaining=t.quantity-t.committed;if(!remaining)continue;(Date.parse(t.requestedAt)>=Date.parse(r.cutoff)?late:onTime).push({requestId:r.id,customerId:r.customerId,trancheId:t.id,requestedAt:t.requestedAt,remaining})}}
 const sort=(a,b)=>a.requestedAt.localeCompare(b.requestedAt)||a.requestId.localeCompare(b.requestId)||a.trancheId.localeCompare(b.trancheId);
 return {onTime:onTime.sort(sort),late:late.sort(sort),writeAllowed:false};
}
// Preserve product/request identities and effective terms. Grouping is
// organizational, not a change to cutoff, queue, purchase or fulfillment.
export function planPreorderGrouping({products,destination,requestId,actor,complete}={}){
 if(complete!==true||!id(requestId)||!id(actor)||!Array.isArray(products)||!products.length||products.length>100||!destination||!['NEW','EXISTING'].includes(destination.kind)||typeof destination.name!=='string'||!destination.name.trim()||destination.name.length>256)fail('INVALID_GROUP');
 if(destination.kind==='EXISTING'&&(!id(destination.id)||!id(destination.revision)||destination.type!=='GENERAL'||!Array.isArray(destination.productKeys)))fail('INVALID_DESTINATION');
 const keys=new Set(destination.productKeys??[]),ids=new Set(),moves=[];
 for(const p of products){if(!p||![p.id,p.campaignId,p.revision,p.productId].every(id)||!(p.variantId===null||id(p.variantId))||p.type!=='GENERAL'||p.campaignProductCount!==1||!utc(p.effectiveCutoff)||!(p.effectiveReleaseDate===null||typeof p.effectiveReleaseDate==='string'&&utc(p.effectiveReleaseDate+'T00:00:00.000Z'))||ids.has(p.id)||p.campaignId===destination.id)fail('INVALID_SOURCE');
 const key=JSON.stringify([p.productId,p.variantId]);if(keys.has(key))fail('PRODUCT_COLLISION_REVIEW');keys.add(key);ids.add(p.id);
 moves.push({preorderProductId:p.id,fromCampaignId:p.campaignId,expectedRevision:p.revision,effectiveCutoff:p.effectiveCutoff,effectiveReleaseDate:p.effectiveReleaseDate,preserveRequestIds:true})}
 return {actor,requestId,destination:{kind:destination.kind,name:destination.name,id:destination.id??null,revision:destination.revision??null},moves,requiresAtomicAppend:true,writeAllowed:false};
}
