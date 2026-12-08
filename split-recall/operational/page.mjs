// Shared Authentication v1 lifecycle. One shared initial status exchange.
// No periodic polling or per-action status requests; actual reads authorize
// independently. The shared client owns expiry and request invalidation.
const message=client=>({
 TOOL_DENIED:'Signed in. Split access is not assigned.',
 DEVICE_DENIED:'This computer is not authorized.',
 SESSION_REQUIRED:'Shared session ended or unavailable. Return to the dashboard.',
 UNAVAILABLE:'Shared sign-in or business connection unavailable.'
})[client.getStatus?.()]??'Shared session ended or unavailable.';
export async function startSplitRecallPage({root,status,client,mount,signOut,back,pageTarget,documentTarget,releasedReads}={}){
 if(!root||!status||typeof mount!=='function'||!client||
 !['check','get','onSessionInvalidated','invalidate','logout'].every(k=>typeof client[k]==='function'))throw TypeError('Approved shared session and Split page required.');
 let active=true,mounted=null,unsubscribe=null,visibilityEpoch=0,hidden=false;
 root.replaceChildren();root.hidden=true;status.textContent='Checking shared employee session…';
 const end=()=>{
  if(!active)return;active=false;visibilityEpoch++;
  try{mounted?.destroy();}finally{
   root.replaceChildren();root.hidden=true;status.textContent=message(client);
   if(unsubscribe){const stop=unsubscribe;unsubscribe=null;stop();}
   signOut?.removeEventListener('click',logout);
   pageTarget?.removeEventListener('pagehide',leave);
   documentTarget?.removeEventListener('visibilitychange',visibility);
  }
 };
 const leave=()=>{try{client.invalidate();}finally{end();}};
 async function logout(){
  try{await client.logout();end();if(typeof back==='function')back();}
  catch{end();status.textContent='Sign-out could not be confirmed. Return to the dashboard to sign out.';}
 }
 async function visibility(){
  if(!active||!mounted)return;
  if(documentTarget?.visibilityState==='hidden'){
   hidden=true;visibilityEpoch++;root.hidden=true;mounted.clear();return;
  }
  if(!hidden)return;hidden=false;const seq=++visibilityEpoch;
  status.textContent='Checking shared employee session…';
  if(await client.check()!==true){end();return;}
  if(active&&seq===visibilityEpoch&&documentTarget?.visibilityState!=='hidden'){
   root.hidden=false;status.textContent='Shared session active. Order review only.';
  }
 }
 try{
  const stop=client.onSessionInvalidated(end);
  if(typeof stop!=='function')throw Error('Shared session subscription unavailable.');
  if(active)unsubscribe=stop;else stop();
  if(active){signOut?.addEventListener('click',logout);pageTarget?.addEventListener('pagehide',leave);documentTarget?.addEventListener('visibilitychange',visibility);}
  if(!active||await client.check()!==true||!active){end();return Object.freeze({destroy:leave,ready:false});}
  mounted=mount({root,releasedReads,get:client.get,onSessionInvalidated:client.onSessionInvalidated});
  if(!active){mounted.destroy();return Object.freeze({destroy:leave,ready:false});}
  if(documentTarget?.visibilityState==='hidden'){hidden=true;mounted.clear();}
  else root.hidden=false;
  status.textContent='Shared session active. Order review only.';
  return Object.freeze({destroy:leave,ready:active});
 }catch(error){leave();throw error;}
}
