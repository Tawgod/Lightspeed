// Shared host mounts ONE compact control on each Orders-family page.
// Read/write callbacks must use the existing admitted Admin settings owner.
// No local preference, fabricated mode, or browser-side notification routing.
export function mountOrdersTestMode({root,readMode,writeMode,onSessionInvalidated}={}){
 if(!root||typeof readMode!=='function'||typeof writeMode!=='function'||typeof onSessionInvalidated!=='function')throw Error('Shared settings host required');
 const doc=root.ownerDocument,wrap=doc.createElement('span'),label=doc.createElement('label'),box=doc.createElement('input'),status=doc.createElement('span');
 const notice=doc.createElement('div');notice.className='hc-orders-test-mode-banner';notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');notice.hidden=true;
 wrap.className='hc-orders-test-mode';box.type='checkbox';box.disabled=true;box.indeterminate=true;
 label.append(box,doc.createTextNode(' Test mode'));status.setAttribute('role','status');status.textContent=' Checking mode…';wrap.append(label,status);root.append(wrap,notice);
 let active=true,busy=false,current=null,generation=0;
 const valid=x=>x&&['normal','test'].includes(x.mode)&&typeof x.forced==='boolean'&&(!x.forced||x.mode==='test')&&typeof x.canChange==='boolean'&&[x.settingsRevision,x.modeRevision].every(v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v));
 function render(){notice.hidden=!!current&&current.mode==='normal'&&!busy;notice.textContent=busy?'Checking notification mode…':!current?'NOTIFICATION MODE UNVERIFIED — Do not send notifications.':current.mode==='test'?'TEST MODE ACTIVE — Notifications use test destinations only. Business records are live.':'';box.checked=current?.mode==='test';box.indeterminate=!current;box.disabled=!active||busy||!current||current.forced||!current.canChange;status.textContent=!current?' Mode unavailable — notifications blocked':busy?' Updating…':current.forced?' Admin test mode':current.mode==='test'?' Test destinations only':' Live notifications'}
 async function refresh(){if(!active||busy)return;const n=++generation;busy=true;current=null;render();try{const v=await readMode();if(active&&n===generation&&valid(v))current=v}catch{}finally{if(active&&n===generation){busy=false;render()}}}
 box.onchange=async()=>{if(!active||busy||!current||current.forced||!current.canChange){render();return}
  const desired=box.checked?'test':'normal',before=current,n=++generation;busy=true;current=null;render();
  try{await writeMode({mode:desired,expectedSettingsRevision:before.settingsRevision,expectedModeRevision:before.modeRevision});if(!active||n!==generation)return;const v=await readMode();if(active&&n===generation&&valid(v))current=v}catch{}finally{if(active&&n===generation){busy=false;render()}}
 };
 function dispose(){if(!active)return;win?.removeEventListener('focus',onFocus);doc.removeEventListener?.('visibilitychange',onVisible);if(timer!==undefined)win?.clearInterval(timer);active=false;generation++;current=null;render();wrap.remove();notice.remove()}
 const win=doc.defaultView;const onFocus=()=>{void refresh()};const onVisible=()=>{if(doc.visibilityState==='visible')void refresh()};win?.addEventListener('focus',onFocus);doc.addEventListener?.('visibilitychange',onVisible);const timer=win?.setInterval(()=>{if(doc.visibilityState==='visible')void refresh()},30000);
 onSessionInvalidated(dispose);void refresh();
 return Object.freeze({refresh,dispose});
}

export const ordersTestModeStyle='.hc-orders-test-mode{display:inline-flex;align-items:center;gap:8px;font-size:12px}.hc-orders-test-mode-banner{margin:4px 0 8px;padding:5px 10px;border:1px solid #d4a34a;border-radius:5px;background:#fff1cf;color:#795000;font-size:12px;font-weight:600}.hc-orders-test-mode-banner[hidden]{display:none!important}';
