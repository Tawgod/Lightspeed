// Unmounted server-side consumer composition. No authentication implementation.
import {createProductReadReview} from './product-read-review.mjs';
export function createSharedSessionConsumer({security,core,scope}) {
 if(typeof security?.currentSession!=='function'||typeof security?.authorize!=='function'||typeof core?.lookup!=='function'||typeof core?.readSelected!=='function')throw Error('Shared services unavailable');
 if(!scope||!['tenant','environment','outlet','sourceRef'].every(k=>typeof scope[k]==='string'&&scope[k].trim()))throw Error('Explicit shared environment and scope required');
 const bound=Object.freeze({tenant:scope.tenant,environment:scope.environment,outlet:scope.outlet,sourceRef:scope.sourceRef});
 let session=null,review=null,busy=false,selected=null;
 const reset=()=>{review?.undo();review=null;session=null;selected=null};
 async function current(){
  const s=await security.currentSession();
  if(s?.status!=='ACTIVE'||typeof s.sessionId!=='string'||!s.sessionId||typeof s.actorId!=='string'||!s.actorId||s.scope?.tenant!==bound.tenant||s.scope?.environment!==bound.environment||s.scope?.outlet!==bound.outlet||s.scope?.sourceRef!==bound.sourceRef)throw Error('Shared session unavailable or expired');
  return s;
 }
 const same=(a,b)=>a?.sessionId===b.sessionId&&a?.actorId===b.actorId;
 async function gate(target){const s=await current();if(!same(session,s))throw Error('Shared session changed');if(await security.authorize({sessionId:s.sessionId,operation:'catalog.product.read',scope:bound,target})!==true)throw Error('Product read denied');return s;}
 const port=Object.fromEntries(['lookup','readSelected'].map(method=>[method,async request=>{const s=await gate(request);const result=await core[method]({sessionId:s.sessionId,...request});await gate(request);return result;} ]));
 async function run(fn,target){if(busy)throw Error('Another request is pending');busy=true;try{const s=await current();if(!same(session,s)){reset();session=s;review=createProductReadReview({readPort:port,scope:bound});}const active=review;await gate(target??selected);const result=await fn(active);await gate(target??selected);if(active!==review)throw Error('Session changed');return result;}catch(e){reset();throw e;}finally{busy=false;}}
 return Object.freeze({lookup:q=>run(r=>{selected=null;return r.lookup(q)},q),select:t=>run(async r=>{const result=await r.select(t);selected={productId:result.productId,variantId:result.variantId};return result},t),stage:(f,v)=>run(r=>r.stage(f,v)),review:()=>run(r=>r.review()),undo:()=>run(r=>r.undo()),revalidate:()=>run(r=>r.revalidate()),clear:reset});
}
