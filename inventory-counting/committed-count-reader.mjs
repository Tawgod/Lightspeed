// Server-only opening-review bridge to Core's protected journal readback.
// Host binds the dedicated full-state projector and current authority; never expose it to a browser.
const exact=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const unavailable=()=>Error('COUNT_COMMITTED_UNAVAILABLE');
export function createCommittedCountReader({tenant,readback}={}){
 if(!id(tenant)||typeof readback!=='function')throw TypeError('Protected journal readback required');
 return async function readCommittedCount(input){
  if(!exact(input,['context','sessionId','outletId'])||!id(input.sessionId)||!id(input.outletId))throw unavailable();
  const {context,sessionId,outletId}=input;
  try{
   const envelope=await readback({context,sessionId,outletId});
   if(!exact(envelope,['state','retryAllowed','revision','result'])||envelope.state!=='verified'||envelope.retryAllowed!==false||!Number.isSafeInteger(envelope.revision)||envelope.revision<1)throw unavailable();
   const s=envelope.result;
   // Journal storage revision starts at one; reducer revision starts at zero.
   if(!s||s.tenant!==tenant||s.sessionId!==sessionId||s.outletId!==outletId||!Number.isSafeInteger(s.revision)||s.revision<0||s.revision!==envelope.revision-1||s.state!=='finalized'||s.finalization?.revision!==s.revision||!Array.isArray(s.entries)||!Array.isArray(s.imports)||!Array.isArray(s.receipts)||!Array.isArray(s.audit))throw unavailable();
   // Existing applicationManifest independently validates the full frozen state/digests.
   return s;
  }catch{throw unavailable()}
 };
}
