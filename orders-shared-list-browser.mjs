import {mountUnifiedOrderList} from './unified-orders-list-view.mjs';
// Use the released shared-web createSharedToolSession supplied by the
// reviewed host package. No token, duplicate session or status polling.
export function mountSharedOrdersList({root,createSharedToolSession,clock=Date.now,windowRef=globalThis.window}={}){
 if(!root?.ownerDocument||typeof createSharedToolSession!=='function'||typeof clock!=='function')throw TypeError('Shared Orders host required');
 const d=root.ownerDocument,button=d.createElement('button'),notice=d.createElement('p'),panel=d.createElement('div');
 button.type='button';button.textContent='Refresh orders';button.disabled=true;notice.setAttribute('role','status');notice.textContent='Checking shared session…';
 root.replaceChildren(button,notice,panel);
 const list=mountUnifiedOrderList({root:panel});
 const client=createSharedToolSession({tool:'orders',basePath:'/HobbyCorner'});
 let closed=false,revision=null,pending=null,unsubscribe;
 function dispose(){
  if(closed)return;closed=true;button.disabled=true;revision=null;list.dispose();
  const status=client.getStatus();
  notice.textContent=status==='TOOL_DENIED'?'Orders access is not assigned.':status==='DEVICE_DENIED'?'This device is not admitted.':status==='UNAVAILABLE'?'Shared session or order service unavailable.':'Order access ended. Return to the dashboard or reload to check your session.';
  root.replaceChildren(notice);
  if(typeof unsubscribe==='function')unsubscribe();windowRef?.removeEventListener?.('pagehide',dispose);
  client.invalidate();
 }
 unsubscribe=client.onSessionInvalidated(dispose);
 if(!closed)windowRef?.addEventListener?.('pagehide',dispose,{once:true});
 const refresh=()=>{
  if(closed||client.getStatus()!=='READY')return Promise.resolve(false);
  if(pending)return pending;
  button.disabled=true;list.clear();notice.textContent='Loading current orders…';
  const work=(async()=>{
   try{
    const r=await client.get('/api/hc/v1/orders/unified-list');
    if(closed)return false;
    const b=r?.body;
    if(r?.status===200&&revision!==null&&b?.revision!==revision){dispose();return false}
    const stamp=Date.parse(b?.observedAt),age=clock()-stamp;
    if(r?.status!==200||b?.coverage!=='COMPLETE'||typeof b.revision!=='string'||!b.revision||typeof b.observedAt!=='string'||!Number.isFinite(stamp)||new Date(stamp).toISOString()!==b.observedAt||!Number.isFinite(age)||age<0||age>60000||!Array.isArray(b.value)||b.value.length>2000||!list.replaceRows(b.value)){
     list.clear();notice.textContent='Complete current order data is unavailable.';return false;
    }
    revision=b.revision;notice.textContent='Current admitted order list.';return true;
   }catch{if(!closed){list.clear();notice.textContent='Order data unavailable. Refresh when ready.';}return false}
   finally{if(!closed)button.disabled=false}
  })();
  pending=work;work.finally(()=>{if(pending===work)pending=null});return work;
 };
 button.addEventListener('click',()=>{void refresh()});
 const ready=(async()=>{if(await client.check()&&!closed){button.disabled=false;return refresh()}return false})();
 return Object.freeze({ready,refresh,dispose});
}

// Host uses this instead of the auth-only banner's session check. BFCache
// restoration starts a fresh client, never resurrects private rows.
export function mountSharedOrdersListPage(options){
 const win=options?.windowRef??globalThis.window;
 let mounted=mountSharedOrdersList(options),closed=false;
 const restore=e=>{if(!closed&&e.persisted){mounted.dispose();mounted=mountSharedOrdersList(options)}};
 win?.addEventListener?.('pageshow',restore);
 return Object.freeze({get ready(){return mounted.ready},refresh:()=>mounted.refresh(),dispose(){if(closed)return;closed=true;win?.removeEventListener?.('pageshow',restore);mounted.dispose()}});
}
