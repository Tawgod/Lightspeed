// Server-only test consumer; no provider, storage, staging or authority implementation.
const exact=(o,k)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const id=x=>typeof x==='string'&&x.length>0&&x.length<=512&&x.trim()===x&&!/[\u0000-\u001f\u007f]/u.test(x);
const target=x=>exact(x,['productId','variantId'])&&id(x.productId)&&(x.variantId===null||id(x.variantId));
const selection=x=>Array.isArray(x)&&x.length>=1&&x.length<=3&&x.every(target)&&new Set(x.map(t=>JSON.stringify([t.productId,t.variantId]))).size===x.length;
const need=(x,c)=>{if(!x)throw Error(c)};
const refused=()=>({state:'undisclosed',retryAllowed:false});
export function createCountConsumer({enabled=false,environment='test',writer,readCommittedCount,readStockEvidence,applicationManifest,prepareOpeningStockReview,compareOpeningStockReview,retainReview,readRetainedReview,clock,maxAgeMs}={}){
 need(environment==='test'&&typeof enabled==='boolean','TEST_ONLY');
 if(!enabled)return Object.freeze({execute:async()=>refused(),prepare:async()=>{throw Error('COUNT_UNAVAILABLE')},preflight:async()=>{throw Error('COUNT_UNAVAILABLE')}});
 need(typeof writer?.execute==='function'&&[readCommittedCount,readStockEvidence,applicationManifest,prepareOpeningStockReview,compareOpeningStockReview,retainReview,readRetainedReview,clock].every(x=>typeof x==='function')&&Number.isSafeInteger(maxAgeMs)&&maxAgeMs>0,'MISSING_SHARED_PORT');
 async function execute(input){
  if(!exact(input,['context','requestId'])||typeof input.requestId!=='string'||!/^[A-Za-z0-9_.:-]{8,150}$/.test(input.requestId))return refused();
  try{return await writer.execute({context:input.context,domain:'inventory',requestId:input.requestId})}catch{return {state:'unknown',retryAllowed:false}}
 }
 async function finalized({context,sessionId,outletId}){
  need(id(sessionId)&&id(outletId),'COUNT_SCOPE');
  const state=await readCommittedCount({context,sessionId,outletId});
  need(state?.sessionId===sessionId&&state.outletId===outletId,'COUNT_SCOPE');
  return applicationManifest(state);
 }
 async function prepare(input){
  need(exact(input,['context','sessionId','outletId','selected'])&&selection(input.selected),'REHEARSAL_SELECTION');
  const {context,sessionId,outletId}=input,selected=structuredClone(input.selected),f=await finalized(input);
  const observations=await readStockEvidence({context,sessionId,outletId,selected,finalized:f});
  const artifact=prepareOpeningStockReview({finalized:f,selected,observations,now:clock(),maxAgeMs});
  need(await retainReview({context,sessionId,outletId,artifact:structuredClone(artifact)})===true,'REVIEW_NOT_RETAINED');
  return artifact;
 }
 async function preflight(input){
  need(exact(input,['context','sessionId','outletId','reviewDigest'])&&typeof input.reviewDigest==='string'&&/^[a-f0-9]{64}$/.test(input.reviewDigest),'REVIEW_MISMATCH');
  const {context,sessionId,outletId,reviewDigest}=input,f=await finalized(input),artifact=await readRetainedReview({context,sessionId,outletId,reviewDigest});
  need(artifact?.digest===reviewDigest&&Array.isArray(artifact.review?.rows),'REVIEW_MISMATCH');
  const selected=artifact.review.rows.map(({productId,variantId})=>({productId,variantId}));need(selection(selected),'REHEARSAL_SELECTION');
  const observations=await readStockEvidence({context,sessionId,outletId,selected,finalized:f});
  return compareOpeningStockReview({artifact,finalized:f,observations,phase:'before',now:clock(),maxAgeMs});
 }
 return Object.freeze({execute,prepare,preflight});
}
