// Existing campaign/product/request and pickup-history projections. No new
// customer scoring store, payment, bot transport or scheduling service.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&iso(x+'T00:00:00.000Z');
const qty=x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647;
const fail=x=>{throw Error(x)};
export function groupPreorderCatalog({campaigns,products,complete,today,now}={}){
 if(complete!==true||!date(today)||!iso(now)||!Array.isArray(campaigns)||!Array.isArray(products))fail('CURRENT_CATALOG_REQUIRED');
 const map=new Map(),seen=new Set();
 for(const c of campaigns){if(!c||!id(c.id)||map.has(c.id)||!['GENERAL','GW_WEEKLY'].includes(c.type)||typeof c.name!=='string'||!c.name.trim()||!['OPEN','CLOSED','SUBMITTED','COMPLETED','CANCELLED','DRAFT'].includes(c.status)||!(c.releaseDate===null||date(c.releaseDate))||!(c.orderDueAt===null||iso(c.orderDueAt))||!Array.isArray(c.channelIds)||c.channelIds.some(x=>!id(x))||new Set(c.channelIds).size!==c.channelIds.length)fail('INVALID_CAMPAIGN');map.set(c.id,{...c,items:[]})}
 for(const p of products){if(!p||!id(p.id)||seen.has(p.id)||!map.has(p.campaignId)||typeof p.name!=='string'||!p.name.trim()||!(p.releaseDate===null||date(p.releaseDate))||typeof p.released!=='boolean'||typeof p.accepting!=='boolean')fail('INVALID_PRODUCT');seen.add(p.id);const c=map.get(p.campaignId),releaseDate=p.releaseDate??c.releaseDate;
 const released=p.released;const overdueExpected=!released&&releaseDate!==null&&releaseDate<today;
 const accepting=!released&&p.accepting&&c.status==='OPEN'&&(c.orderDueAt===null||Date.parse(c.orderDueAt)>Date.parse(now));
 c.items.push({...p,releaseDate,released,overdueExpected,accepting,publicState:released?'RELEASED':overdueExpected?'RELEASE_DATE_REVIEW':accepting?'ACCEPTING':'CLOSED_AWAITING_RELEASE'});
 }
 const singles=[],groups=[],channels=new Map(),review=[];
 for(const c of map.values()){
 if(c.items.length===1&&c.type==='GENERAL')singles.push(c);else groups.push(c);
 if(['DRAFT','CANCELLED','COMPLETED'].includes(c.status))continue;
 for(const p of c.items){if(p.released)continue;if(p.overdueExpected){review.push({campaignId:c.id,productId:p.id,releaseDate:p.releaseDate});continue}
 for(const ch of c.channelIds){if(!channels.has(ch))channels.set(ch,[]);channels.get(ch).push({campaignId:c.id,productId:p.id,campaignName:c.name,name:p.name,releaseDate:p.releaseDate,accepting:p.accepting,state:p.publicState})}
 }
 }
 return {singles,groups,channelLists:[...channels].map(([channelId,items])=>({channelId,items:items.sort((a,b)=>(a.releaseDate??'9999-12-31').localeCompare(b.releaseDate??'9999-12-31')||a.name.localeCompare(b.name))})),review,publicationAllowed:false};
}
// Nonpickup requires verified allocation, a passed deadline, actual customer
// notice evidence and explicit staff confirmation. Late pickup/cancel are not
// misses. No automatic deposit/charge or irreversible queue change.
export function planPickupAccountability({allocation,customerId,actor,requestId,now,confirmedUncollected,notificationAccepted,policy,history}={}){
 if(!allocation||!id(allocation.id)||!id(allocation.revision)||!id(customerId)||allocation.customerId!==customerId||!id(actor)||!id(requestId)||!iso(now)||!['special-order-item','preorder-request'].includes(allocation.type)||allocation.status!=='READY'||!qty(allocation.quantity)||!qty(allocation.pickedUp)||allocation.quantity<=allocation.pickedUp||!iso(allocation.readyAt)||!iso(allocation.deadlineAt)||Date.parse(allocation.readyAt)>Date.parse(allocation.deadlineAt)||Date.parse(allocation.deadlineAt)>Date.parse(now)||confirmedUncollected!==true||notificationAccepted!==true)fail('VERIFIED_MISSED_PICKUP_REQUIRED');
 if(!policy||!id(policy.revision)||!qty(policy.preorderMissThreshold)||policy.preorderMissThreshold===0||!qty(policy.specialOrderMissThreshold)||policy.specialOrderMissThreshold===0||!Array.isArray(history))fail('CURRENT_POLICY_REQUIRED');
 const seen=new Set();let preorder=0,special=0;
 for(const e of history){if(!e||e.customerId!==customerId||!id(e.allocationId)||!['special-order-item','preorder-request'].includes(e.type)||!iso(e.occurredAt)||Date.parse(e.occurredAt)>Date.parse(now)||typeof e.verified!=='boolean')fail('INVALID_HISTORY');
 if(e.event!=='NO_PICKUP'||!e.verified)continue;const k=JSON.stringify([e.type,e.allocationId]);if(seen.has(k))continue;seen.add(k);if(e.type==='preorder-request')preorder++;else special++;
 }
 if(seen.has(JSON.stringify([allocation.type,allocation.id])))fail('ALREADY_RECORDED');
 if(allocation.type==='preorder-request')preorder++;else special++;
 return {event:{type:'NO_PICKUP',allocationId:allocation.id,sourceType:allocation.type,customerId,actor,requestId,occurredAt:now,quantity:allocation.quantity-allocation.pickedUp,expectedRevision:allocation.revision},policyRevision:policy.revision,preorderMisses:preorder,specialOrderMisses:special,allocationPriorityReview:preorder>=policy.preorderMissThreshold,depositReview:special>=policy.specialOrderMissThreshold,automaticPenaltyAllowed:false,paymentAllowed:false,requiresAtomicAppend:true};
}
