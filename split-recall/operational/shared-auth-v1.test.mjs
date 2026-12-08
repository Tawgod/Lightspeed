import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharedToolSession} from '@hobby-corner/shared-web/session';
import {launchAuthenticatedSplitRecall} from './entry.mjs';
class Element{
 constructor(tag,doc){this.tag=tag;this.ownerDocument=doc;this.children=[];this.value='';this.textContent='';this.listeners={};this.hidden=false;}
 append(...n){this.children.push(...n)}replaceChildren(...n){this.children=n}setAttribute(k,v){this[k]=v}addEventListener(k,v){this.listeners[k]=v}
}
const doc={createElement(t){return new Element(t,doc)}};
const all=(n,t)=>[...(n.tag===t?[n]:[]),...n.children.flatMap(x=>all(x,t))];
const events=()=>({handlers:new Map(),addEventListener(k,v){if(!this.handlers.has(k))this.handlers.set(k,new Set());this.handlers.get(k).add(v)},removeEventListener(k,v){this.handlers.get(k)?.delete(v)},fire(k,e={}){for(const f of [...(this.handlers.get(k)??[])])f(e)}});
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
const session='/HobbyCorner/private/session',search='/HobbyCorner/tools/split-recall/api/hc/v1/customers/search?q=Alex&limit=100';
const reply=(status,body)=>({status,ok:status===200,json:async()=>body});
const data=()=>reply(200,{version:'hc.alpha.read/1',readOnly:true,revision:'r',observedAt:'2026-12-08T12:00:00.000Z',complete:true,data:[{customerId:'001',name:'Alex'},{customerId:'002',name:'Alex'}]});
function setup({tools=['split'],read=async()=>data()}={}){
 const root=doc.createElement('main'),status={},pageTarget=events(),documentTarget=events(),calls=[],factories=[];
 documentTarget.visibilityState='visible';
 const factory=opts=>{factories.push(opts);return createSharedToolSession({...opts,documentRef:documentTarget,windowRef:pageTarget,now:()=>1000,fetchImpl:async(path,options)=>{
  calls.push({path,options});if(path===session)return reply(200,{status:'AUTHENTICATED',session:{employeeId:'1',tools,idleUntil:61000,expiresAt:121000}});if(path===search)return read();throw Error('Unexpected request');
 }})};
 const ctl=launchAuthenticatedSplitRecall({root,status,createSharedToolSession:factory,pageTarget,documentTarget,releasedReads:['customer.search']});
 return {root,status,pageTarget,documentTarget,calls,factories,ctl};
}
function clickSearch(root){all(root,'input')[0].value='Alex';all(root,'button').find(b=>b.textContent==='Search customers').listeners.click()}
test('released shared client one status exchange and direct exact authorized read; no polling',async()=>{const s=setup();assert.equal(await s.ctl.ready,true);assert.deepEqual(s.factories,[{tool:'split',basePath:'/HobbyCorner'}]);assert.deepEqual(s.calls.map(c=>c.path),[session]);clickSearch(s.root);await flush();assert.deepEqual(s.calls.map(c=>c.path),[session,search]);assert.ok(s.calls.every(c=>c.options.credentials==='same-origin'&&c.options.cache==='no-store'&&c.options.redirect==='error'&&c.options.method===undefined));assert.equal(all(s.root,'option').filter(o=>['001','002'].includes(o.value)).length,2);s.ctl.destroy();assert.equal(s.root.children.length,0)});
test('signed-in unassigned employee makes no business request',async()=>{const s=setup({tools:['products']});assert.equal(await s.ctl.ready,false);assert.deepEqual(s.calls.map(c=>c.path),[session]);assert.match(s.status.textContent,/not assigned/);assert.equal(s.root.children.length,0);s.ctl.destroy()});
test('request-bound operation denial clears protected view without retry or alternate path',async()=>{const s=setup({read:async()=>reply(403,{error:{code:'DENIED'}})});await s.ctl.ready;clickSearch(s.root);await flush();assert.deepEqual(s.calls.map(c=>c.path),[session,search]);assert.equal(s.root.children.length,0);assert.equal(s.root.hidden,true);s.ctl.destroy()});
test('pagehide clears and BFCache restore creates a fresh single client',async()=>{const s=setup();await s.ctl.ready;clickSearch(s.root);await flush();s.pageTarget.fire('pagehide');assert.equal(s.root.children.length,0);s.pageTarget.fire('pageshow',{persisted:true});await flush();assert.deepEqual(s.calls.map(c=>c.path),[session,search,session]);assert.equal(s.factories.length,2);assert.equal(s.root.hidden,false);assert.equal(all(s.root,'option').filter(o=>['001','002'].includes(o.value)).length,0);s.ctl.destroy()});
test('late business response after pagehide is discarded',async()=>{let resolve;const s=setup({read:()=>new Promise(r=>resolve=r)});await s.ctl.ready;clickSearch(s.root);s.pageTarget.fire('pagehide');resolve(data());await flush();assert.equal(s.root.children.length,0);assert.deepEqual(s.calls.map(c=>c.path),[session,search]);s.ctl.destroy()});
