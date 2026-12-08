// Operational enhancement of the existing Count shell. The Web host injects
// the exact HC-TOOL-AUTH/1 factory and reviewed capability mode. No login,
// session issuer, route registration, grant, persistence or mutation here.
import {createProtectedCountRead,protectedLookupKinds} from './protected-read.mjs';
const activeRoots=new WeakSet();
const messages={CHECKING:'Checking shared employee session…',READY:'Shared session active. Count saving is unavailable.',TOOL_DENIED:'Signed in, but Inventory Counting is not assigned.',DEVICE_DENIED:'Device access denied.',SESSION_REQUIRED:'Shared session ended. Sign in through the dashboard.',UNAVAILABLE:'Shared session unavailable. Reopen the tool.'};
export function mountCountSharedSession({root,createSharedToolSession,basePath='/HobbyCorner',mode='pin-only',reviewedReadTarget,windowRef=globalThis.window}={}){
 if(!root?.ownerDocument||typeof root.querySelector!=='function'||typeof createSharedToolSession!=='function'||!['','/HobbyCorner'].includes(basePath)||!['pin-only','reviewed','catalog'].includes(mode)||activeRoots.has(root))throw Error('PROTECTED_HOST_REQUIRED');
 const q=s=>{const n=root.querySelector(s);if(!n)throw Error('COUNT_SHELL_REQUIRED');return n};
 const doc=root.ownerDocument,code=q('#code'),name=q('#name'),qty=q('#qty'),status=q('#scan-status'),matches=q('#matches'),clear=q('#clear'),notice=q('.notice'),count=q('#count');
 const parent=code.closest('label')?.parentElement,findName=name.closest('label')?.nextElementSibling;
 if(!parent||findName?.tagName!=='BUTTON'||!count.disabled||!findName.disabled)throw Error('COUNT_SHELL_REQUIRED');
 // Validate the reviewed target before any session request.
 createProtectedCountRead({mode,reviewedReadTarget,get:async()=>{throw Error('UNAVAILABLE')}}).dispose();
 const make=(tag,text='')=>{const n=doc.createElement(tag);n.textContent=text;return n};
 const namespace=make('select');namespace.setAttribute('aria-label','Identifier namespace');for(const k of protectedLookupKinds){const o=make('option',k);o.value=k;namespace.append(o)}
 namespace.value='UPC';const find=make('button',mode==='reviewed'?'Read reviewed product':'Find identifier');find.type='button';parent.append(namespace,find);
 let client=null,reader=null,unsub=null,closed=false,generation=0,task=0,busy=false;const listeners=[];
 const listen=(node,event,fn,options)=>{node.addEventListener(event,fn,options);listeners.push(()=>node.removeEventListener(event,fn,options))};
 const empty=message=>{matches.replaceChildren();const tr=make('tr'),td=make('td',message);td.colSpan=4;td.className='empty';tr.append(td);matches.append(tr)};
 const ready=()=>!closed&&client?.getStatus()==='READY'&&reader!==null;
 function sync(){const allowed=ready()&&!busy;code.disabled=name.disabled=!(allowed&&mode==='catalog');namespace.hidden=mode!=='catalog';namespace.disabled=!(allowed&&mode==='catalog');find.hidden=mode==='pin-only';find.disabled=!allowed||mode==='pin-only'||(mode==='reviewed'&&reviewedAttempted);findName.disabled=!(allowed&&mode==='catalog');qty.disabled=true;count.disabled=true;}
 function erase(message){task++;busy=false;reader?.clear();code.value=name.value='';qty.value='1';empty('No product results loaded.');status.textContent=message;sync()}
 function stop(reason='SESSION_REQUIRED'){generation++;const old=client;client=null;reader?.dispose();reader=null;unsub?.();unsub=null;old?.invalidate();notice.textContent=messages[reason]??messages.UNAVAILABLE;erase('No count was saved. Protected product access unavailable.');}
 async function start(){if(closed)return;stop('CHECKING');const g=generation;let c;try{c=createSharedToolSession({tool:'count',basePath});client=c;unsub=c.onSessionInvalidated(()=>{if(client===c)stop(c.getStatus())});if(!await c.check()||closed||g!==generation||client!==c)return;reader=createProtectedCountRead({get:c.get,mode,reviewedReadTarget});notice.textContent=messages.READY;status.textContent=mode==='catalog'?'Scan or search products. No counts can be recorded.':mode==='reviewed'?'Read the host-reviewed product. No counts can be recorded.':'Product data has not been released.';sync()}catch{if(g===generation)stop('UNAVAILABLE')}}
 function details(d){matches.replaceChildren();const tr=make('tr');for(const v of [d.name??d.productId,d.variantId??'Nonvariant',d.complete?'Complete returned projection':'Partial returned projection','Not counted'])tr.append(make('td',v));matches.append(tr);status.textContent='Product '+d.productId+' / '+(d.variantId??'nonvariant')+' · revision '+d.revision+' · observed '+d.observedAt+'. No count recorded.'}
 async function work(fn,apply){if(!ready()||busy)return;const g=generation,t=++task;busy=true;sync();empty('Reading product data…');try{const r=await fn();if(!closed&&g===generation&&t===task&&ready())apply(r)}catch{if(!closed&&g===generation&&t===task){empty('No verified product results.');status.textContent='Read unavailable or stale. Search again when authorized.'}}finally{if(g===generation&&t===task){busy=false;sync()}}}
 function search(kind){if(mode!=='catalog'||!ready()||busy)return;const value=kind==='exact'?code.value:name.value;void work(()=>reader.lookup({kind,value,...(kind==='exact'?{namespace:namespace.value}:{})}),r=>{matches.replaceChildren();status.textContent=r.status==='AMBIGUOUS'?'Ambiguous identifier — set item aside or explicitly select the verified product.':r.status+' — no count recorded.';if(!r.candidates.length){empty('No returned candidates.');return}for(const c of r.candidates){const tr=make('tr'),cell=make('td'),b=make('button','Select');b.type='button';b.disabled=c.active!==true||!['EXACT_UNIQUE','AMBIGUOUS','CANDIDATES'].includes(r.status);const t=task;b.onclick=()=>{if(t===task&&!b.disabled)void work(()=>reader.select({productId:c.productId,variantId:c.variantId}),details)};cell.append(b);tr.append(make('td',c.name+' / '+c.productId),make('td',c.variantId??'Nonvariant'),make('td',c.active===true?'Active':'Unavailable'),cell);matches.append(tr)}})}
 let reviewedAttempted=false;
 listen(find,'click',()=>{if(mode==='catalog')search('exact');else if(mode==='reviewed'&&ready()&&!reviewedAttempted){reviewedAttempted=true;void work(reader.reviewed,details)}});
 listen(findName,'click',()=>search('name'));
 for(const [input,kind] of [[code,'exact'],[name,'name']])listen(input,'keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)search(kind)}},true);
 for(const input of [code,name,namespace])listen(input,'input',()=>{if(ready()){task++;busy=false;reader.clear();empty('Ready to search.');status.textContent='No count recorded.';sync()}});
 listen(clear,'click',e=>{e.stopImmediatePropagation();erase('Input cleared. No count was saved.');if(!code.disabled)code.focus()},true);
 if(windowRef?.addEventListener){listen(windowRef,'pagehide',()=>stop());listen(windowRef,'pageshow',e=>{if(e.persisted&&!closed){reviewedAttempted=false;void start()}})}
 activeRoots.add(root);sync();const started=start();
 return Object.freeze({started,dispose(){if(closed)return;closed=true;stop();for(const off of listeners.splice(0))off();namespace.remove();find.remove();activeRoots.delete(root)}});
}
