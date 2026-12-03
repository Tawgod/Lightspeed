import test from 'node:test';
import assert from 'node:assert/strict';
import {launchSplitRecall} from './entry.mjs';
class Element{
 constructor(tag,doc){this.tag=tag;this.ownerDocument=doc;this.children=[];this.value='';this.textContent='';this.listeners={};}
 append(...n){this.children.push(...n)}replaceChildren(...n){this.children=n}setAttribute(k,v){this[k]=v}addEventListener(k,v){this.listeners[k]=v}
}
const doc={createElement(t){return new Element(t,doc)}};
const all=(n,t)=>[...(n.tag===t?[n]:[]),...n.children.flatMap(x=>all(x,t))];
const env=data=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r',observedAt:'2026-12-03T12:00:00.000Z',complete:true,data}});
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};
const setup=(get,check=async()=>true)=>{const root=doc.createElement('main'),status={},listeners=new Set(),client={check,get,onSessionInvalidated(fn){listeners.add(fn);return()=>listeners.delete(fn)},schedule(){},invalidate(){for(const f of [...listeners])f()},async logout(){this.invalidate()}};return {root,status,client,listeners}};
const search=r=>{all(r,'input')[0].value='Alex';all(r,'button').find(b=>b.textContent==='Search customers').listeners.click()};
test('admitted standalone entry runs shared customer review and exact selection',async()=>{const calls=[],s=setup(async p=>{calls.push(p);return env([{customerId:'001',name:'Alex'},{customerId:'002',name:'Alex'}])});const page=await launchSplitRecall(s);assert.equal(page.ready,true);assert.equal(calls.length,0);search(s.root);await flush();assert.deepEqual(calls,['/api/hc/v1/customers/search?q=Alex&limit=100']);assert.equal(all(s.root,'option').filter(o=>o.value==='001'||o.value==='002').length,2);assert.equal(all(s.root,'button').filter(x=>['Recall to Register','Partial Pickup','Combine selected orders','Transfer deposit to credit'].includes(x.textContent)&&x.disabled).length,4);page.destroy();assert.equal(s.listeners.size,0);assert.equal(s.root.children.length,0)});
test('denied standalone entry never renders search or calls data',async()=>{let calls=0;const s=setup(async()=>{calls++},async()=>false);const p=await launchSplitRecall(s);assert.equal(p.ready,false);assert.equal(calls,0);assert.equal(s.root.children.length,0);assert.equal(s.listeners.size,0)});
test('standalone late result after withdrawal cannot display or start dependent reads',async()=>{let resolve,calls=0;const s=setup(()=>{calls++;return new Promise(r=>resolve=r)});await launchSplitRecall(s);search(s.root);s.client.invalidate();resolve(env([{customerId:'001',name:'Alex'}]));await flush();assert.equal(calls,1);assert.equal(s.root.children.length,0);assert.equal(s.listeners.size,0);assert.equal(s.root.hidden,true)});
