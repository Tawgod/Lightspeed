// One instance per trusted Core request. This is evidence association, not authorization.
import {isDeepStrictEqual as equal} from 'node:util';
import {projectInventoryObservation} from './inventoryAlphaProjection.js';
const copy=structuredClone;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const queryKeys=['scope','productId','variantId','outletId','providerId','observedAt'];
export function bindInventoryAlphaEvidence({readCurrentObservation,clock=Date.now,maxObservationAgeMs,maxEffectiveAgeMs}={}){
 if(typeof readCurrentObservation!=='function'||typeof clock!=='function'||![maxObservationAgeMs,maxEffectiveAgeMs].every(v=>Number.isSafeInteger(v)&&v>0))throw TypeError('Trusted current evidence and freshness policy required');
 let bound=null,proof=null,selected=null,busy=false,closed=false;
 function close(){closed=true;bound=null;proof=null;selected=null;}
 async function current(query){
  // Host selects independent current proof, not a caller's raw row or proposed projection.
  const e=copy(await readCurrentObservation(copy(query)));
  if(closed||!e||query.outletId!==query.scope?.location||query.providerId!==e.providerId||query.observedAt!==e.observedAt)throw Error('OBSERVATION_CHANGED');
  const result=projectInventoryObservation({scope:query.scope,productId:query.productId,variantId:query.variantId,original:e.raw,e,clock,maxObservationAgeMs,maxEffectiveAgeMs});
  if(proof!==null&&!equal(proof,e))throw Error('OBSERVATION_CHANGED');
  return {e,result};
 }
 async function guarded(work){
  if(closed)return null;
  if(busy){close();return null;}
  busy=true;
  try{return await work();}catch{close();return null;}finally{busy=false;}
 }
 return Object.freeze({
  // Core's owner projection calls this after the provider observation is retrieved.
  readObservation:q=>guarded(async()=>{
   if(!exact(q,queryKeys)||!exact(q.scope,['tenant','environment','location','sourceRef','revision'])||bound!==null&&!equal(bound,q))throw Error('OBSERVATION_SCOPE');
   const query=copy(q),{e}=await current(query);
   if(closed) return null;
   if(bound===null){bound=query;proof=e;}
   return copy(e);
  }),
  // Security's existing selector does not receive any proposed data or timestamp.
  // Re-read the exact independently retained proof pinned by this request's owner read.
  readInventoryEvidence:q=>guarded(async()=>{
   if(bound===null||!exact(q,['scope','target'])||!exact(q.target,['id','variantId'])||!equal(q.scope,bound.scope)||q.target.id!==bound.productId||q.target.variantId!==bound.variantId)throw Error('OBSERVATION_SCOPE');
   const {result}=await current(bound);
   if(closed)return null;
   const {verified,...projection}=result;
   selected=copy(projection);
   return {verified,scope:copy(bound.scope),projection};
  }),
  // Existing Core final-disclosure hook: called after Security, immediately before response.
  // This is only a source-currentness fence, not proof of an authorization decision.
  async confirmDisclosure(q){
   const ok=await guarded(async()=>{
    if(bound===null||selected===null||!exact(q,['operation','input','authority','projection'])||q.operation!=='inventory.read'||!exact(q.input,['id','variantId'])||q.input.id!==bound.productId||q.input.variantId!==bound.variantId||!exact(q.authority,['binding','scope'])||typeof q.authority.binding!=='string'||!q.authority.binding.trim()||!equal(q.authority.scope,bound.scope)||!equal(q.projection,selected))throw Error('DISCLOSURE_SCOPE');
    const {result}=await current(bound),{verified,...projection}=result;
    return !closed&&verified===true&&equal(projection,selected)&&equal(projection,q.projection);
   });
   close();return ok===true;
  },
  close
 });
}
