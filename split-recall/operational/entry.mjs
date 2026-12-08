import {startSplitRecallPage} from './page.mjs';
import {mountSplitRecall} from './mount.mjs';
// The host supplies the released shared client, not a local identity issuer.
export function launchSplitRecall({root,status,client,signOut,back,pageTarget,documentTarget,releasedReads}={}){
 return startSplitRecallPage({root,status,client,signOut,back,pageTarget,documentTarget,releasedReads,mount:mountSplitRecall});
}
// Use the exact Web release's createSharedToolSession factory. This entry
// REPLACES the auth-only banner on a protected read-enabled page, never runs
// alongside it. Host must independently admit exact Split routes first.
export function launchAuthenticatedSplitRecall({root,status,createSharedToolSession,signOut,back,pageTarget=globalThis.window,documentTarget=globalThis.document,basePath='/HobbyCorner',releasedReads}={}){
 if(!Array.isArray(releasedReads)||!releasedReads.includes('customer.search'))throw TypeError('Explicit released Split reads required.');
 releasedReads=Object.freeze([...releasedReads]);
 if(typeof createSharedToolSession!=='function'||basePath!=='/HobbyCorner'||!root||!status||!pageTarget?.addEventListener||!pageTarget?.removeEventListener)throw TypeError('Released Shared Web client and canonical Split page required.');
 let closed=false,epoch=0,current=null;
 const run=async()=>{
  if(closed)return false;const seq=++epoch;
  current?.invalidate();
  const client=createSharedToolSession({tool:'split',basePath});
  current=client;
  try{
   const page=await launchSplitRecall({root,status,client,signOut,back,pageTarget,documentTarget,releasedReads});
   if(closed||seq!==epoch){page.destroy();return false;}return page.ready;
  }catch(error){if(!closed&&seq===epoch){root.replaceChildren();root.hidden=true;status.textContent='Shared Split review unavailable.';}return false;}
 };
 const restore=e=>{if(e.persisted)void run();};
 pageTarget.addEventListener('pageshow',restore);
 const ready=run();
 return Object.freeze({ready,destroy(){if(closed)return;closed=true;epoch++;pageTarget.removeEventListener('pageshow',restore);current?.invalidate();root.replaceChildren();root.hidden=true;}});
}
