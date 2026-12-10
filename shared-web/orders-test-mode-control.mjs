// Shared host mounts ONE compact control on each Orders-family page.
// Read/write callbacks must use the existing admitted Admin settings owner.
// No local preference, fabricated mode, or browser-side notification routing.
export function mountOrdersTestMode({root,readMode,writeMode,onSessionInvalidated}={}){
 if(!root||typeof readMode!=='function'||typeof writeMode!=='function'||typeof onSessionInvalidated!=='function')throw Error('Shared settings host required');
 const doc=root.ownerDocument,wrap=doc.createElement('span'),label=doc.createElement('label'),box=doc.createElement('input'),status=doc.createElement('span');
 wrap.className='hc-orders-test-mode';box.type='checkbox';box.disabled=true;box.indeterminate=true;
 label.append(box,doc.createTextNode(' Test mode'));status.setAttribute('role','status');status.textContent=' Checking mode…';wrap.append(label,status);root.append(wrap);
 let active=true,busy=false,current=null,generation=0;
 const valid=x=>x&&['normal','test'].includes(x.mode)&&typeof x.forced==='boolean'&&(!x.forced||x.mode==='test')&&typeof x.canChange==='boolean'&&[x.settingsRevision,x.modeRevision].every(v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v));
 function render(){box.checked=current?.mode==='test';box.indeterminate=!current;box.disabled=!active||busy||!current||current.forced||!current.canChange;status.textContent=!current?' Mode unavailable — notifications blocked':busy?' Updating…':current.forced?' Admin test mode':current.mode==='test'?' Test destinations only':' Live notifications'}
 async function refresh(){if(!active)return;const n=++generation;busy=true;current=null;render();try{const v=await readMode();if(active&&n===generation&&valid(v))current=v}catch{}finally{if(active&&n===generation){busy=false;render()}}}
 box.onchange=async()=>{if(!active||busy||!current||current.forced||!current.canChange){render();return}
  const desired=box.checked?'test':'normal',before=current,n=++generation;busy=true;current=null;render();
  try{await writeMode({mode:desired,expectedSettingsRevision:before.settingsRevision,expectedModeRevision:before.modeRevision});if(!active||n!==generation)return;const v=await readMode();if(active&&n===generation&&valid(v))current=v}catch{}finally{if(active&&n===generation){busy=false;render()}}
 };
 function dispose(){active=false;generation++;current=null;render();wrap.remove()}
 onSessionInvalidated(dispose);void refresh();
 return Object.freeze({refresh,dispose});
}
