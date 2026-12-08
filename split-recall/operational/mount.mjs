import {mountSplitSharedReview} from './shared-review.generated.mjs';

// Web owns the authenticated host and same-session GET adapter. This module
// never creates sessions, grants, vendor clients or a second application.
export function mountSplitRecall({root,get,onSessionInvalidated,releasedReads}={}){
  if(typeof get!=='function'||typeof onSessionInvalidated!=='function')throw new TypeError('Approved shared host adapters required.');
  let active=true,ui=null,unsubscribe=null;
  function destroy(){
    if(!active)return;
    active=false;
    try{ui?.destroy();}finally{if(unsubscribe){const stop=unsubscribe;unsubscribe=null;stop();}}
  }
  try{
    ui=mountSplitSharedReview({root,releasedReads,get:async path=>{
      if(!active)throw Object.assign(new Error('SESSION_REQUIRED'),{code:'SESSION_REQUIRED'});
      const result=await get(path);
      if(!active)throw Object.assign(new Error('SESSION_REQUIRED'),{code:'SESSION_REQUIRED'});
      return result;
    }});
    const stop=onSessionInvalidated(destroy);
    if(typeof stop!=='function')throw new TypeError('Shared invalidation unsubscribe required.');
    if(active)unsubscribe=stop;else stop();
    return Object.freeze({destroy,clear(){if(active)ui.clear();}});
  }catch(error){destroy();throw error;}
}
