// Server-only, read-only projection for Core createInventoryJournalReadback.
// Host binds exact receipt-purpose authorization to this requestId at every phase.
// Never use absence of a receipt as evidence of no effect, or retry a mutation here.
const id=x=>typeof x==='string'&&x.length>0&&x.length<=512&&x.trim()===x&&!/[\u0000-\u001f\u007f]/u.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(x);
const need=ok=>{if(!ok)throw Error('COUNT_RECEIPT_UNAVAILABLE')};
export function createCountReceiptProjector({requestId}={}){
 need(key(requestId));
 return async function project({tenant,sessionId,outletId,state,revision:headRevision}={}){
  need([tenant,sessionId,outletId].every(id)&&state?.tenant===tenant&&state.sessionId===sessionId&&state.outletId===outletId&&rev(state.revision)&&rev(headRevision)&&headRevision===state.revision+1&&['open','finalized'].includes(state.state)&&Array.isArray(state.receipts)&&Array.isArray(state.audit));
  const receipts=state.receipts.filter(x=>x?.requestId===requestId),events=state.audit.filter(x=>x?.requestId===requestId);
  need(receipts.length===1&&events.length===1);
  const r=receipts[0].receipt,a=events[0];
  need(typeof receipts[0].digest==='string'&&/^[a-f0-9]{64}$/.test(receipts[0].digest)&&r?.requestId===requestId&&r.sessionId===sessionId&&rev(r.revision)&&r.revision>=1&&r.revision<=state.revision&&a.revision===r.revision&&id(a.actorId)&&['add','import','correct','finalize'].includes(a.operation));
  need(r.state===(a.operation==='finalize'?'finalized':'open')&&Array.isArray(r.affected)&&Array.isArray(a.affected)&&r.affected.length<=500&&r.affected.every(id)&&new Set(r.affected).size===r.affected.length&&a.affected.length===r.affected.length&&a.affected.every((v,i)=>v===r.affected[i]));
  need(a.operation==='finalize'?r.affected.length===0&&state.state==='finalized'&&state.finalization?.requestId===requestId&&state.finalization.revision===r.revision:a.operation==='import'?r.affected.length>=1:r.affected.length===1);
  return {requestId,sessionId,outletId,committedRevision:r.revision,currentRevision:state.revision,operation:a.operation,affectedEntryIds:[...r.affected],state:state.state,retryAllowed:false};
 };
}
