import {createOrdersEntryReadDispatch} from './orders-entry-core-reads.mjs';
import {mountOperationalOrderEntry} from './orders-entry-operational-ui.mjs';
// Shared Web supplies a fresh protected body factory, exact shared client and
// its reviewed mutation transport. No second auth banner or PIN prompt.
export function mountSharedOrdersEntryPage({root,buildBody,createSharedToolSession,readOperations,writeCapabilities=[],writeDispatch,readSelectedProductEvidence,newRequestId,windowRef=globalThis.window,notify=()=>{}}={}){
 if(!root?.ownerDocument||typeof buildBody!=='function'||typeof createSharedToolSession!=='function'||!Array.isArray(readOperations)||!Array.isArray(writeCapabilities)||writeCapabilities.length&&typeof writeDispatch!=='function')throw TypeError('Reviewed shared entry mount required');
 let active=null,disposed=false;
 const start=()=>{
  const client=createSharedToolSession({tool:'orders',basePath:'/HobbyCorner'});
  let closed=false,mounted,unsubscribe;
  const clear=()=>{
   if(closed)return;closed=true;mounted?.dispose();
   root.replaceChildren();
   const message=root.ownerDocument.createElement('p');message.setAttribute('role','status');
   const s=client.getStatus();
   message.textContent=s==='TOOL_DENIED'?'Special Orders access is not assigned.':s==='DEVICE_DENIED'?'This device is not admitted.':'Special Orders session or service unavailable. Return to the dashboard or reload.';
   root.append(message);if(typeof unsubscribe==='function')unsubscribe();
  };
  const close=()=>{clear();client.invalidate()};
  unsubscribe=client.onSessionInvalidated(clear);
  if(closed)unsubscribe();
  const ready=(async()=>{
   try{
    if(!await client.check()||closed||disposed)return false;
    const body=buildBody();if(!body?.querySelector||!body?.ownerDocument)throw Error('Exact owner body required');
    root.replaceChildren(body);
    const dispatch=createOrdersEntryReadDispatch({client,releasedOperations:readOperations});
    mounted=mountOperationalOrderEntry({root:body,scopeRevision:null,learnRevisionFromRead:true,dispatch,capabilities:writeCapabilities,newRequestId,
     writeDispatch:q=>{if(closed||client.getStatus()!=='READY')throw Error('Session ended');return writeDispatch(q)},
     readSelectedProductEvidence,subscribeInvalidation:client.onSessionInvalidated,notify});
    if(closed){mounted.dispose();return false}
    return true;
   }catch{close();return false}
  })();
  return Object.freeze({ready,close});
 };
 const hide=()=>active?.close();
 const restore=e=>{if(!disposed&&e.persisted){active?.close();active=start()}};
 active=start();windowRef?.addEventListener?.('pagehide',hide);windowRef?.addEventListener?.('pageshow',restore);
 return Object.freeze({get ready(){return active.ready},dispose(){if(disposed)return;disposed=true;windowRef?.removeEventListener?.('pagehide',hide);windowRef?.removeEventListener?.('pageshow',restore);active?.close()}});
}
