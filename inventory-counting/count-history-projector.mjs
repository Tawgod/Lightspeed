// Count UI projection for Core createInventoryJournalReadback. No storage or authority.
// Host must bind verified tenant/outlet/session and current history disclosure rights.
const exact=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const id=x=>typeof x==='string'&&x.length>0&&x.length<=512&&x.trim()===x&&!/[\u0000-\u001f\u007f]/u.test(x);
const revision=x=>Number.isSafeInteger(x)&&x>=0;
const validPair=x=>x&&id(x.productId)&&(x.variantId===null||id(x.variantId));
const pair=x=>({productId:x.productId,variantId:x.variantId});
const status=new Set(['EXACT_UNIQUE','AMBIGUOUS','NO_MATCH','INCOMPLETE','INACTIVE','PENDING','UNAVAILABLE']);
const require=(ok,code='COUNT_HISTORY_UNAVAILABLE')=>{if(!ok)throw Error(code)};
export function createCountHistoryProjector({history,page}={}){
 require(typeof history==='function'&&exact(page,['query','limit','offset','expectedRevision']));
 const {query,limit,offset,expectedRevision}=page;
 require(typeof query==='string'&&query.length<=512&&Number.isSafeInteger(limit)&&limit>=1&&limit<=100&&revision(offset)&&offset<=Number.MAX_SAFE_INTEGER-limit-1&&(expectedRevision===null?offset===0:revision(expectedRevision)));
 return async function project({tenant,sessionId,outletId,state,revision:headRevision}={}){
  require([tenant,sessionId,outletId].every(id)&&state?.tenant===tenant&&state.sessionId===sessionId&&state.outletId===outletId&&revision(state.revision)&&revision(headRevision)&&headRevision===state.revision+1&&['open','finalized'].includes(state.state));
  require(expectedRevision===null||expectedRevision===state.revision,'COUNT_HISTORY_CHANGED');
  // Ask the existing owner history function for one extra row, never a full raw journal.
  const result=history(state,{query,limit:limit+1,offset});
  require(result?.revision===state.revision&&Array.isArray(result.entries)&&result.entries.length<=limit+1);
  const entries=result.entries.slice(0,limit).map(e=>{
   const o=e.original,c=e.current,r=c?.resolution;
   require(id(e.entryId)&&revision(e.revision)&&e.revision>=1&&id(o?.actorId)&&id(o?.source?.sourceId)&&['scan','manual','csv'].includes(o.source.kind)&&typeof c?.removed==='boolean'&&typeof c.quantity==='string'&&/^\d{1,12}(?:\.\d{1,6})?$/.test(c.quantity)&&status.has(r?.status));
   require(o.identifier===null?validPair(o.selection):o.selection===null&&typeof o.identifier==='string'&&o.identifier.length<=256&&o.identifier.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(o.identifier));
   require(r.status!=='EXACT_UNIQUE'||validPair(r)&&id(r.name));
   require(r.status!=='AMBIGUOUS'||Array.isArray(r.candidates)&&r.candidates.every(validPair));
   return {entryId:e.entryId,revision:e.revision,identifier:o.identifier,selection:o.selection===null?null:pair(o.selection),actorId:o.actorId,sourceId:o.source.sourceId,sourceKind:o.source.kind,quantity:c.quantity,removed:c.removed,resolution:{status:r.status,...(r.status==='EXACT_UNIQUE'?{...pair(r),name:r.name}:{}),...(r.status==='AMBIGUOUS'?{candidates:r.candidates.map(pair)}:{})}};
  });
  return {sessionId,outletId,revision:state.revision,state:state.state,entries,nextOffset:result.entries.length>limit?offset+limit:null};
 };
}
