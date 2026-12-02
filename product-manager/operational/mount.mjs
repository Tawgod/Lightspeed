// Owner page body mount for the future private shared portal. No standalone server,
// login, vendor client, credentials, writes, fake rows or production fallback.
import {createProductManagerReadConsumer} from '../rehearsal/core-alpha-consumer.mjs';
import {bindCoreAlphaView} from '../rehearsal/core-alpha-view.mjs';
import {createWorkspace} from './workspace.mjs';
import {pageBody} from './page-body.mjs';
const mountedRoots=new WeakSet();
export const productManagerRoute=Object.freeze({id:'products',owner:'Product Manager',path:'/tools/product-manager/'});
// Proposed feature-local composition seam for Web/Core/Security review, not an
// authorized browser/session contract. get must use current request-bound Core
// authority. onSessionInvalidated must notify on logout, expiry/revocation or
// scope/identity changes; the host remounts after independent admission.
export function mountProductManager({root,get,onSessionInvalidated,buildLabelPrintRequest,renderLabelPdf}={}){
 if(!root||typeof root.querySelector!=='function'||typeof root.replaceChildren!=='function'||typeof get!=='function'||typeof onSessionInvalidated!=='function')throw Error('PROTECTED_HOST_REQUIRED');
 if(mountedRoots.has(root))throw Error('PRODUCT_MANAGER_ALREADY_MOUNTED');
 mountedRoots.add(root);
 let view,unsubscribe,closed=false;
 const close=()=>{if(closed)return;closed=true;try{view?.dispose();}finally{mountedRoots.delete(root);root.replaceChildren();if(typeof unsubscribe==='function')unsubscribe();}};
 try{
  // Only reviewed static owner markup; never interpolate provider data as HTML.
  root.innerHTML=pageBody;
  view=bindCoreAlphaView(root,createProductManagerReadConsumer({get:async path=>{if(closed)throw Error('SESSION_REQUIRED');const response=await get(path);if(closed)throw Error('SESSION_REQUIRED');return response;}}),{extended:true,workspace:createWorkspace({buildLabelPrintRequest}),renderLabelPdf:typeof renderLabelPdf==='function'?async request=>{if(closed)throw Error('SESSION_REQUIRED');const pdf=await renderLabelPdf(request);if(closed)throw Error('SESSION_REQUIRED');return pdf;}:undefined});
  unsubscribe=onSessionInvalidated(close);
  if(typeof unsubscribe!=='function')throw Error('SESSION_INVALIDATION_REQUIRED');
  if(closed)unsubscribe();
  return Object.freeze({dispose:close});
 }catch(e){close();throw e;}
}
