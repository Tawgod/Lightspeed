// Server-only Product Manager adapter to the released sharedWriter.mjs facade.
// Construct per admitted host request, never in the browser. This is not an
// endpoint, staging store, authorization issuer, provider or retry engine.
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(v);
const exact=(v,ks)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Reflect.ownKeys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'));
const unavailable=()=>({state:'undisclosed',retryAllowed:false});
const unknown=()=>({state:'unknown',retryAllowed:false});
export function createProductManagerStagedWriter({writer,context}={}){
 if(typeof window!=='undefined')throw Error('SERVER_ONLY');
 if(!context||!writer||!['execute','reconcile','bulk','restore'].every(k=>typeof writer[k]==='function'))throw Error('APPROVED_SHARED_WRITER_REQUIRED');
 // Request context belongs exclusively to the existing host. The caller supplies
 // only an already durably staged key, never effect/payload/approval or authority.
 async function invoke(mode,input,keys){
  if(!exact(input,keys)||keys.some(k=>!key(input[k]))||mode==='restore'&&input.requestId===input.originalRequestId)return unavailable();
  try{
   const result=await writer[mode]({context,domain:'catalog',...input});
   // Shared facade is the authority for outcomes. Unknown/disclosure denial are
   // not proof of no effect; never transform them into retryable failures.
   if(!result||result.retryAllowed!==false||!['verified','partial','unknown','undisclosed','conflict','revision_conflict'].includes(result.state)||result.state==='partial'&&mode!=='bulk')return unknown();
   return structuredClone(result);
  }catch{return unknown();}
 }
 return Object.freeze({execute:input=>invoke('execute',input,['requestId']),reconcile:input=>invoke('reconcile',input,['requestId']),bulk:input=>invoke('bulk',input,['batchId']),restore:input=>invoke('restore',input,['requestId','originalRequestId'])});
}
