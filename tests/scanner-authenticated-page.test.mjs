import test from 'node:test';
import assert from 'node:assert/strict';
import {mountAuthenticatedScannerPage} from '../extension/product-scanner/scanner-authenticated-page.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const clientPath=process.env.HC_SHARED_TOOL_CLIENT_PATH?pathToFileURL(process.env.HC_SHARED_TOOL_CLIENT_PATH):new URL('../shared-web/tool-session-client.mjs',import.meta.url);
const clientBytes=readFileSync(clientPath);
assert.equal(createHash('sha1').update('blob '+clientBytes.length+'\0').update(clientBytes).digest('hex'),'4eccdd491789e1951011aab9d8279db4e4cf100d','exact released shared client required');
const {createSharedToolSession}=await import(clientPath.href);
class El{
 constructor(doc,tag){this.ownerDocument=doc;this.tag=tag;this.children=[];this.listeners=new Map();this.value='';this.disabled=false;this.checked=false;this.textContent='';this.files=[];}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 addEventListener(k,f){if(!this.listeners.has(k))this.listeners.set(k,new Set());this.listeners.get(k).add(f);}
 removeEventListener(k,f){this.listeners.get(k)?.delete(f);}
 setAttribute(k,v){this[k]=v;}
 querySelector(s){for(const n of this.children){if(s[0]==='#'?n.id===s.slice(1):n.tag===s)return n;const c=n.querySelector(s);if(c)return c;}return null;}
 async fire(k,e={}){for(const fn of [...(this.listeners.get(k)??[])])await fn({preventDefault(){},...e});}
 focus(){}select(){}
}
const fake=()=>{const doc={createElement:t=>new El(doc,t),visibilityState:'visible'},root=new El(doc,'main'),status=new El(doc,'p'),win=new El(doc,'window');doc.addEventListener=win.addEventListener.bind(win);doc.removeEventListener=win.removeEventListener.bind(win);root.append(new El(doc,'section'));return {doc,root,status,win};};
const reply=(tools=['scanner'],employeeId='E1')=>({ok:true,status:200,json:async()=>({status:'AUTHENTICATED',session:{employeeId,tools,idleUntil:1000000,expiresAt:2000000}})});
function setup({fetchImpl,localDocumentReview=true}={}){
 const {doc,root,status,win}=fake(),calls=[],clients=[];
 const fetcher=async (path,options)=>{calls.push({path,options});return fetchImpl?fetchImpl(path,options):reply();};
 const page=mountAuthenticatedScannerPage({root,status,windowRef:win,localDocumentReview,createSession:opts=>{const c=createSharedToolSession({...opts,documentRef:doc,fetchImpl:fetcher,now:()=>100});clients.push(c);return c;}});
 return {root,status,win,calls,clients,page,doc};
}
test('assigned employee mounts actual local review, one status request, no catalog or storage',async t=>{
 const x=setup();t.after(()=>x.page.dispose());assert.equal(await x.page.ready,true);assert.equal(x.calls.length,1);assert.equal(x.calls[0].path,'/HobbyCorner/private/session');assert.equal(x.calls[0].options.credentials,'same-origin');assert.equal(x.root.querySelector('#scan-identifier'),null);
 const input=x.root.querySelector('#scanner-document-text');input.value='Vendor SKU,Qty\n0007,2';x.root.querySelector('#scanner-document-separator').value='comma';await x.root.querySelector('#scanner-document-inspect').fire('click');x.root.querySelector('#scanner-document-type').value='INVOICE';await x.root.querySelector('#scanner-document-preview').fire('click');assert.match(x.root.querySelector('#scanner-document-range').textContent,/1–1 of 1/);assert.equal(x.root.querySelector('table').children[1].children[1].textContent,'0007');assert.equal(x.calls.length,1);x.clients[0].invalidate('TOOL_DENIED');assert.equal(x.root.children.length,0);assert.equal(input.value,'');assert.match(x.status.textContent,/not assigned/);
});
test('no assignment, device denial, no session, unavailable leave document controls unmounted',async t=>{
 for(const [r,expected] of [[reply([]),/not assigned/],[{ok:false,status:403},/not authorized/],[{ok:false,status:401},/Sign in/],[{ok:false,status:503},/unavailable/]]){
  const x=setup({fetchImpl:async()=>r});t.after(()=>x.page.dispose());assert.equal(await x.page.ready,false);assert.equal(x.calls.length,1);assert.equal(x.root.querySelector('#scanner-document-file'),null);assert.match(x.status.textContent,expected);
 }
});
test('pagehide clears local data, restored page makes one fresh shared check; no duplicate mount',async t=>{
 const x=setup();t.after(()=>x.page.dispose());await x.page.ready;const input=x.root.querySelector('#scanner-document-text');input.value='private local text';await x.win.fire('pagehide');assert.equal(input.value,'');assert.equal(x.root.children.length,0);assert.equal(x.clients.length,1);
 await x.win.fire('pageshow',{persisted:true});assert.equal(x.clients.length,2);assert.equal(x.calls.length,2);assert.ok(x.root.querySelector('#scanner-document-text'));
 assert.throws(()=>mountAuthenticatedScannerPage({root:x.root,status:x.status,windowRef:x.win,createSession:()=>{}}),/REVIEWED_SCANNER_HOST_REQUIRED/);
});
test('pending admission cannot mount after pagehide; local scope off remains disabled',async t=>{
 let resolve;const x=setup({fetchImpl:()=>new Promise(r=>resolve=r)});t.after(()=>x.page.dispose());await x.win.fire('pagehide');resolve(reply());assert.equal(await x.page.ready,false);assert.equal(x.root.querySelector('#scanner-document-file'),null);
 const y=setup({localDocumentReview:false});t.after(()=>y.page.dispose());assert.equal(await y.page.ready,true);assert.equal(y.root.querySelector('#scanner-document-file'),null);assert.equal(y.calls.length,1);
});
