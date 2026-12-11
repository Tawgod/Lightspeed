// Feature-owned planning over existing Orders and Core evidence. No vendor
// calls, grants, scheduling, inventory mutation or new persistence service.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const qty=x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647;
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const statuses=new Set(['PREORDER','OOS','READY_TO_ORDER','ORDERED','BACKORDERED','RECEIVED','HELD','CUSTOMER_NOTIFIED','COMPLETED','CANCELLED']);
const waiting=new Set(['PREORDER','OOS','READY_TO_ORDER','ORDERED','BACKORDERED']);
const terminal=new Set(['COMPLETED','CANCELLED']);
const fail=x=>{throw Error(x)};
const target=x=>JSON.stringify([x.productId,x.variantId,x.outletId]);
const validTarget=x=>id(x.productId)&&(x.variantId===null||id(x.variantId))&&id(x.outletId);
const lineKey=x=>JSON.stringify([x.poId,x.lineId]);
export function planOrderActivity({item,action,actor,requestId,occurredAt,transition}={}){
 if(!item||!id(item.id)||!id(item.revision)||!statuses.has(item.status)||!id(actor)||!id(requestId)||!iso(occurredAt)||!action)fail('INVALID_ACTIVITY');
 const base={itemId:item.id,expectedRevision:item.revision,actor,requestId,occurredAt};
 if(action.type==='STATUS'){
  if(!statuses.has(action.status)||typeof transition!=='function'||transition(item.status,action.status)!=='allow')fail('INVALID_TRANSITION');
  return {...base,type:'STATUS',before:item.status,after:action.status,requiresAtomicAppend:true};
 }
 if(terminal.has(item.status))fail('TERMINAL_ITEM');
 if(action.type==='ORDER_ATTEMPT'){
  if(!waiting.has(item.status)||!id(action.supplierId)||!['REQUESTED','SUBMITTED','BACKORDERED','UNAVAILABLE','FAILED','UNKNOWN'].includes(action.outcome)||typeof action.note!=='string'||action.note.length>2000)fail('INVALID_ATTEMPT');
  return {...base,type:'ORDER_ATTEMPT',supplierId:action.supplierId,outcome:action.outcome,note:action.note,requiresAtomicAppend:true};
 }
 if(action.type==='EDIT'){
  if(!['quantity','notes','supplierId','releaseDate'].includes(action.field)||!Object.hasOwn(item,action.field)||Object.is(item[action.field],action.value))fail('INVALID_EDIT');
  const v=action.value;if(action.field==='quantity'?(!qty(v)||v===0||!qty(item.allocated)||!qty(item.pickedUp)||item.allocated+item.pickedUp>v):action.field==='notes'?typeof v!=='string'||v.length>2000:action.field==='supplierId'?v!==null&&!id(v):v!==null&&!(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&iso(v+'T00:00:00.000Z')))fail('INVALID_EDIT_VALUE');
  return {...base,type:'EDIT',field:action.field,before:item[action.field],after:v,requiresAtomicAppend:true};
 }
 fail('INVALID_ACTION');
}
// Source observations are not physical reservations. PO additions/removals,
// receipts and stock are tracked separately. Never infer a receipt from stock.
export function planOrderSupplyReview({orders,poLines,stock,previous,complete,observedAt,revision,now=Date.now()}={}){
 if(complete!==true||!id(revision)||!iso(observedAt)||!Number.isSafeInteger(now)||now-Date.parse(observedAt)<0||now-Date.parse(observedAt)>60000||![orders,poLines,stock,previous].every(Array.isArray))fail('CURRENT_COMPLETE_EVIDENCE_REQUIRED');
 const seen=new Set(),poSeen=new Set(),stockSeen=new Set(),prior=new Map(),changes=[];
 for(const p of previous){if(!p||!id(p.poId)||!id(p.lineId)||!validTarget(p)||!qty(p.ordered)||!qty(p.received)||p.received>p.ordered||prior.has(lineKey(p)))fail('INVALID_PRIOR');prior.set(lineKey(p),p)}
 for(const p of poLines){if(!p||!id(p.poId)||!id(p.lineId)||!validTarget(p)||!qty(p.ordered)||!qty(p.received)||p.received>p.ordered||!['DRAFT','ORDERED','RECEIVING','RECEIVED','CLOSED','CANCELLED'].includes(p.status)||poSeen.has(lineKey(p)))fail('INVALID_PO');poSeen.add(lineKey(p));const old=prior.get(lineKey(p));if(old&&target(old)!==target(p))fail('PO_IDENTITY_CHANGED');if(!old||old.ordered!==p.ordered||old.received!==p.received||old.status!==p.status)changes.push({kind:!old?'PO_LINE_DISCOVERED':'PO_LINE_CHANGED',poId:p.poId,lineId:p.lineId,productId:p.productId,variantId:p.variantId,outletId:p.outletId,previous:old??null,current:{...p},requiresReview:!!old&&(p.received<old.received||p.ordered<old.ordered)});}
 for(const p of previous)if(!poSeen.has(lineKey(p)))changes.push({kind:'PO_LINE_ABSENT',poId:p.poId,lineId:p.lineId,requiresReview:true});
 for(const s of stock){if(!s||!validTarget(s)||stockSeen.has(target(s))||!qty(s.availableUnreserved))fail('INVALID_STOCK');stockSeen.add(target(s))}
 const rows=[];
 for(const o of orders){if(!o||!id(o.id)||!id(o.revision)||!validTarget(o)||!statuses.has(o.status)||!qty(o.outstanding)||!qty(o.allocated)||o.allocated>o.outstanding||seen.has(o.id))fail('INVALID_ORDER');seen.add(o.id);if(terminal.has(o.status)||!o.outstanding)continue;
  const matching=poLines.filter(p=>target(p)===target(o)&&!['CANCELLED','CLOSED'].includes(p.status));
  const active=matching.filter(p=>['ORDERED','RECEIVING'].includes(p.status)&&p.ordered>p.received);
  const available=stock.find(s=>target(s)===target(o));
  rows.push({itemId:o.id,expectedRevision:o.revision,unallocated:o.outstanding-o.allocated,poCandidates:matching.map(p=>({poId:p.poId,lineId:p.lineId,status:p.status,ordered:p.ordered,received:p.received})),orderingEvidence:active.length?'ON_SUBMITTED_PO':matching.some(p=>p.status==='DRAFT')?'ON_DRAFT_PO':'NO_CURRENT_PO_EVIDENCE',stockAvailable:available?.availableUnreserved??null,allocationReview:!!available&&available.availableUnreserved>0&&o.outstanding>o.allocated,automaticStatusAllowed:false});
 }
 return {revision,observedAt,changes,rows,requiresCurrentTransaction:true,stockMutationAllowed:false,notificationAllowed:false};
}
