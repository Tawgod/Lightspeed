import {validateOrderEntryDraft,validateOrderProductDraft} from './orders-entry-plan.mjs';
// Browser-only review/save controller. Uses only the released host's exact
// stage/execute/reconcile callbacks, never a new writer or bearer/session.
const operations=['productCreate','productEdit','orderCreate'];
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,100}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const copy=x=>structuredClone(x);
const validate=(op,d)=>{if(op==='orderCreate')return validateOrderEntryDraft(d);const p=validateOrderProductDraft(d);if(p.kind!==(op==='productCreate'?'create':'edit'))throw Error('Wrong product proposal');return p};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function createOrdersEntryFlow({dispatch,newRequestId,subscribeInvalidation,onChange=()=>{}}={}){
 if(![dispatch,newRequestId,subscribeInvalidation,onChange].every(f=>typeof f==='function'))throw TypeError('Approved entry host required');
 let state={phase:'IDLE'},closed=false,generation=0,unsubscribe;
 const publish=x=>{state=x;try{onChange(copy(x))}catch{}return copy(x)};
 const dispose=()=>{if(closed)return;closed=true;generation++;publish({phase:'CLOSED'});if(typeof unsubscribe==='function')unsubscribe()};
 const present=()=>copy(state);
 const blocked=()=>state.phase==='STAGING'||state.phase==='SAVING'||state.phase==='INSPECTING'||state.phase==='UNCONFIRMED';
 async function review(operation,draft){
  if(closed||blocked()||!operations.includes(operation))throw Error('Resolve the current request first');
  const data=validate(operation,draft),requestId=newRequestId();
  if(!key(requestId))throw Error('Request reference unavailable');
  const g=++generation;publish({phase:'STAGING',operation,requestId,draft:data});
  let r;
  try{r=await dispatch({operation,mode:'stage',input:{requestId,draft:copy(data)}})}catch{}
  if(closed||g!==generation)return present();
  if(r?.state!=='staged'||r.requestId!==requestId||r.operation!==operation||!digest(r.digest)||typeof r.summary!=='string'||!r.summary.trim()||r.summary.length>6000){
   // Stage-only failure cannot dispatch a business mutation. The owner
   // retains any durable stage; nothing is retried automatically.
   return publish({phase:'REVIEW_UNAVAILABLE',operation,requestId});
  }
  return publish({phase:'REVIEWED',operation,requestId,digest:r.digest,summary:r.summary,draft:data});
 }
 async function result(mode,before){
  const g=++generation;
  publish({...before,phase:mode==='execute'?'SAVING':'INSPECTING'});
  let r;
  try{r=await dispatch({operation:before.operation,mode,input:{requestId:before.requestId,digest:before.digest}})}catch{}
  if(closed||generation!==g)return present();
  if(r?.state==='verified'&&r.retryAllowed===false&&r.result!==null&&typeof r.result==='object'&&!Array.isArray(r.result)){
   return publish({phase:'VERIFIED',operation:before.operation,requestId:before.requestId,receipt:copy(r.result)});
  }
  // "Undisclosed" can also follow a committed effect. Never infer failure
  // or run execute again. Inspection is a different owner-granted operation.
  return publish({phase:'UNCONFIRMED',operation:before.operation,requestId:before.requestId,digest:before.digest,summary:before.summary});
 }
 async function save(currentDraft){
  if(closed||state.phase!=='REVIEWED')throw Error('Current review required');
  const before=present(),current=validate(before.operation,currentDraft);
  if(!same(before.draft,current)){publish({phase:'IDLE'});throw Error('Draft changed. Review the new values before saving.')}
  return result('execute',before);
 }
 async function inspect(){
  if(closed||state.phase!=='UNCONFIRMED')throw Error('No unresolved request');
  return result('reconcile',present());
 }
 function clear(){if(closed||blocked())return false;generation++;publish({phase:'IDLE'});return true}
 unsubscribe=subscribeInvalidation(dispose);
 if(typeof unsubscribe!=='function'){dispose();throw Error('Shared invalidation hook required')}
 if(closed)unsubscribe();
 return Object.freeze({state:present,review,save,inspect,clear,dispose});
}
