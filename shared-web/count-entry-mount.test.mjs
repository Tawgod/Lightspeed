import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {connectOperationalReadPage} from './native-operational-reads.mjs';

test('mounted count uses shared authority, exact selection and clears on session invalidation',async()=>{
 class E{constructor(){this.value='';this.disabled=false;this.children=[];this.cells=[];this.listeners={};this.textContent=''}append(e){this.children.push(e)}replaceChildren(){this.children=[];this.cells=[]}insertRow(){const e=new E();this.children.push(e);return e}insertCell(){const e=new E();this.cells.push(e);this.children.push(e);return e}addEventListener(n,f){this.listeners[n]=f}}
 const m=new Map(),el=id=>{if(!m.has(id))m.set(id,new E());return m.get(id)},listeners={},calls=[];el('qty').value='2';el('hc-count-kind').value='UPC';
 const document={getElementById:el,createElement:()=>new E()},window={addEventListener:(name,fn)=>listeners[name]=fn};
 const html=connectOperationalReadPage('inventory.html',readFileSync(new URL('./public-mount-assets/inventory.html',import.meta.url),'utf8'));
 runInNewContext([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1],{document,window,URLSearchParams});
 assert.equal(el('count').disabled,true);let invalidate;
 const port={getOpenCount:async()=>({sessionId:'C1',outletId:'O1',revision:3,state:'open'}),assertNoUnresolved:async()=>true,newRequestId:()=> 'count-001',addEntry:async req=>{calls.push(req);return {state:'committed',requestId:req.requestId,sessionId:'C1',entryId:'E1',revision:4,readbackVerified:true}},inspect:async()=>null};
 const session={tool:'count',countEntry:port,onSessionInvalidated:fn=>{invalidate=fn},get:async path=>path.includes('/catalog/')?{status:200,body:{version:'hc.alpha.read/1',data:{candidates:[{productId:'0001',variantId:null,name:'Kit',active:true}]}}}:{status:200,body:{data:[{outletId:'O1',onHand:2}]}}};
 listeners['hc:tool-session-ready']({detail:session});await new Promise(r=>setImmediate(r));el('code').value='000123';el('hc-count-lookup').onclick();await new Promise(r=>setImmediate(r));await el('matches').children[0].cells[3].children[0].onclick();assert.equal(el('count').disabled,false);
 el('count').onclick();await new Promise(r=>setImmediate(r));assert.deepEqual(JSON.parse(JSON.stringify(calls[0])),{requestId:'count-001',sessionId:'C1',outletId:'O1',expectedRevision:3,selection:{productId:'0001',variantId:null},quantity:2});invalidate();assert.equal(el('count').disabled,true);assert.equal(el('code').value,'');
});
