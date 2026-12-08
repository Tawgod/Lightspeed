// HC-TOOL-AUTH/1 consumer composition. Shared Web supplies the exact released
// createSharedToolSession from its own package. No separate PIN, credentials,
// status preflight per request, or authorization decision in Product Manager.
import {mountProductManager} from './mount.mjs';
const messages=Object.freeze({TOOL_DENIED:'Signed in. Product Manager access is not assigned.',DEVICE_DENIED:'This computer is not authorized.',SESSION_REQUIRED:'Shared session or protected product access ended. Return to the Hobby Corner dashboard.',UNAVAILABLE:'Shared sign-in or product service unavailable.'});
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(Object.getOwnPropertyDescriptor(v,k)??{},'value'));
const activeRoots=new WeakSet();
const fullOps=Object.freeze(['catalog.lookup','catalog.name','catalog.selection','product.read','catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields']);
// Deployment capability only, never an employee grant. Select a bounded mode
// until the entire full read set has actually been released by Core/Web.
function releaseConfig(release){
 if(exact(release,['mode','target'])&&release.mode==='bounded'&&exact(release.target,['productId','variantId'])&&validId(release.target.productId)&&(release.target.variantId===null||validId(release.target.variantId)))return Object.freeze({mode:'bounded',target:Object.freeze({...release.target})});
 if(exact(release,['mode','operations'])&&release.mode==='full'&&Array.isArray(release.operations)&&release.operations.length===fullOps.length&&new Set(release.operations).size===fullOps.length&&fullOps.every(op=>release.operations.includes(op)))return Object.freeze({mode:'full'});
 throw Error('EXACT_PRODUCT_READ_RELEASE_REQUIRED');
}
export function mountAuthenticatedProductManager({root,status,createSharedToolSession,release,windowRef=globalThis.window,buildLabelPrintRequest,renderLabelPdf}={}){
 if(!root||typeof root.replaceChildren!=='function'||!status||status===root||typeof createSharedToolSession!=='function'||typeof windowRef?.addEventListener!=='function'||typeof windowRef?.removeEventListener!=='function')throw Error('SHARED_WEB_HOST_REQUIRED');
 const config=releaseConfig(release);
 if(config.mode==='bounded'&&(buildLabelPrintRequest!==undefined||renderLabelPdf!==undefined))throw Error('BOUNDED_READ_ONLY');
 if(activeRoots.has(root))throw Error('PRODUCT_MANAGER_ALREADY_MOUNTED');
 activeRoots.add(root);
 let client=null,mounted=null,unsubscribe=null,epoch=0,disposed=false,hidden=false;
 const clear=()=>{mounted?.dispose();mounted=null;root.replaceChildren();};
 const closeClient=()=>{epoch++;unsubscribe?.();unsubscribe=null;const old=client;client=null;old?.invalidate();clear();};
 async function start(){
  if(disposed||hidden)return false;
  closeClient();const generation=epoch;status.textContent='Checking shared employee session…';
  try{
   // Exactly one check on open or BFCache restoration; no schedule/poll.
   const c=createSharedToolSession({tool:'products',basePath:'/HobbyCorner'});
   if(!c||!['check','get','getStatus','invalidate','onSessionInvalidated'].every(k=>typeof c[k]==='function'))throw Error('SHARED_CLIENT_REQUIRED');
   client=c;
   const current=()=>!disposed&&!hidden&&epoch===generation&&client===c;
   unsubscribe=c.onSessionInvalidated(()=>{if(current()){clear();status.textContent=messages[c.getStatus()]??messages.UNAVAILABLE;}});
   if(typeof unsubscribe!=='function')throw Error('SHARED_CLIENT_REQUIRED');
   if(!await c.check()||!current())return false;
   const get=async path=>{
    if(!current()||c.getStatus()!=='READY')throw Error('SESSION_REQUIRED');
    const response=await c.get(path);
    if(!current()||c.getStatus()!=='READY')throw Error('SESSION_REQUIRED');
    return response;
   };
   mounted=mountProductManager({root,get,onSessionInvalidated:c.onSessionInvalidated,...(config.mode==='bounded'?{reviewedReadTarget:config.target}:{buildLabelPrintRequest,renderLabelPdf})});
   if(!current()||c.getStatus()!=='READY'){clear();return false;}
   status.textContent=config.mode==='bounded'?'Shared session active — approved product read only.':'Shared session active — product workspace. Saving requires separately released write access.';
   return true;
  }catch{if(!disposed&&epoch===generation){closeClient();status.textContent=messages.UNAVAILABLE;}return false;}
 }
 const pagehide=()=>{hidden=true;closeClient();status.textContent='Shared session view closed.';};
 const pageshow=e=>{if(e.persisted&&!disposed&&hidden){hidden=false;void start();}};
 windowRef.addEventListener('pagehide',pagehide);windowRef.addEventListener('pageshow',pageshow);
 const ready=start();
 return Object.freeze({ready,dispose(){if(disposed)return;disposed=true;closeClient();windowRef.removeEventListener('pagehide',pagehide);windowRef.removeEventListener('pageshow',pageshow);activeRoots.delete(root);status.textContent='Product Manager closed.';}});
}
