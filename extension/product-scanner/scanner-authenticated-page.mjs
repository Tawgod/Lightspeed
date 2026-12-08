// Scanner page lifecycle; the one shared Web client is supplied by the host.
// No login, policy issuer, local credentials, provider calls or fallback auth.
import {mountProductScanner} from './scanner-operational.mjs';
const mounted=new WeakSet();
const message={
 CHECKING:'Checking shared employee sign-in…',
 READY:'Shared PIN session active. Scanner access assigned.',
 TOOL_DENIED:'Signed in. Scanner access is not assigned.',
 DEVICE_DENIED:'This computer is not authorized.',
 SESSION_REQUIRED:'Sign in on the Hobby Corner dashboard.',
 UNAVAILABLE:'Shared sign-in or Scanner temporarily unavailable.'
};
export function mountAuthenticatedScannerPage({root,status,createSession,releaseOperations=[],localDocumentReview=false,windowRef=globalThis.window}={}){
 if(!root||typeof root.replaceChildren!=='function'||!status||root===status||root.contains?.(status)||typeof createSession!=='function'||typeof windowRef?.addEventListener!=='function'||typeof windowRef.removeEventListener!=='function'||!Array.isArray(releaseOperations)||typeof localDocumentReview!=='boolean'||mounted.has(root))throw Error('REVIEWED_SCANNER_HOST_REQUIRED');
 const operations=Object.freeze([...releaseOperations]);
 mounted.add(root);
 let active=null,view=null,epoch=0,disposed=false,opened=false;
 function clearView(){if(view){try{view.dispose()}finally{view=null;root.replaceChildren()}}else if(opened)root.replaceChildren();}
 function stop(){epoch++;const prior=active;active=null;try{prior?.invalidate()}finally{clearView();}}
 function show(reason){status.textContent=message[reason]??message.UNAVAILABLE;}
 async function start(){
  if(disposed)return false;
  stop();const e=epoch;show('CHECKING');
  try{
   const c=createSession({tool:'scanner',basePath:'/HobbyCorner',windowRef});
   active=c;
   c.onSessionInvalidated(()=>{if(disposed||e!==epoch||active!==c)return;clearView();show(c.getStatus());});
   if(!await c.check()||disposed||e!==epoch||active!==c)return false;
   opened=true;
   view=mountProductScanner({root,get:c.get,onSessionInvalidated:c.onSessionInvalidated,releaseOperations:operations,localDocumentReview});
   if(c.getStatus()!=='READY'){clearView();show(c.getStatus());return false;}
   show('READY');c.schedule();return true;
  }catch{if(!disposed&&e===epoch){stop();show('UNAVAILABLE');}return false;}
 }
 const onHide=()=>{if(disposed)return;stop();show('SESSION_REQUIRED');};
 const onShow=e=>{if(!disposed&&e.persisted)return start();};
 windowRef.addEventListener('pagehide',onHide);windowRef.addEventListener('pageshow',onShow);
 const ready=start();
 return Object.freeze({ready,dispose(){if(disposed)return;disposed=true;try{stop();}finally{windowRef.removeEventListener('pagehide',onHide);windowRef.removeEventListener('pageshow',onShow);mounted.delete(root);}}});
}
