// Split page lifecycle only. The host supplies its approved shared session
// client; the tool never creates a login, grants access or calls a vendor.
export async function startSplitRecallPage({root,status,client,mount,signOut,back,pageTarget}={}) {
  if(!root || !status || typeof mount!=='function' || !client ||
    !['check','get','onSessionInvalidated','schedule','invalidate','logout'].every(k=>typeof client[k]==='function'))
    throw new TypeError('Approved shared session and Split page required.');
  let active=true, mounted=null, unsubscribe=null;
  root.replaceChildren(); root.hidden=true;
  status.textContent='Checking shared employee session…';
  const end=()=>{
    if(!active)return;
    active=false;
    try{mounted?.destroy();}finally{
      root.replaceChildren();root.hidden=true;
      status.textContent='Shared session ended or unavailable.';
      if(unsubscribe){const stop=unsubscribe;unsubscribe=null;stop();}
      signOut?.removeEventListener('click',logout);
      pageTarget?.removeEventListener('pagehide',leave);
    }
  };
  const leave=()=>{try{client.invalidate();}finally{end();}};
  async function logout(){try{await client.logout();}finally{end();if(typeof back==='function')back();}}
  try{
    const stop=client.onSessionInvalidated(end);
    if(typeof stop!=='function')throw Error('Shared session subscription unavailable.');
    if(active)unsubscribe=stop;else stop();
    if(active){signOut?.addEventListener('click',logout);pageTarget?.addEventListener('pagehide',leave);}
    if(!active||await client.check()!==true||!active){end();return Object.freeze({destroy:leave,ready:false});}
    mounted=mount({root,get:client.get,onSessionInvalidated:client.onSessionInvalidated});
    if(!active){mounted.destroy();return Object.freeze({destroy:leave,ready:false});}
    root.hidden=false;status.textContent='Shared session active. Order review only.';
    client.schedule();
    return Object.freeze({destroy:leave,ready:active});
  }catch(error){leave();throw error;}
}
