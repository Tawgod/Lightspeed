import test from 'node:test';
import assert from 'node:assert/strict';
import {mountSplitRecall} from '../split-recall/operational/mount.mjs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const check=test,eq=assert.equal;

class Element{constructor(tag,doc){this.tag=tag;this.ownerDocument=doc;this.children=[];this.value='';this.textContent='';this.listeners={};}append(...n){this.children.push(...n)}replaceChildren(...n){this.children=n}setAttribute(k,v){this[k]=v}addEventListener(k,v){this.listeners[k]=v}}
const doc={createElement(t){return new Element(t,doc)}};
const root=()=>doc.createElement('main');
const all=(n,t)=>[...(n.tag===t?[n]:[]),...n.children.flatMap(x=>all(x,t))];


check('requires shared host adapters',()=>{let failed=false;try{mountSplitRecall({root:root(),get:async()=>{}})}catch{failed=true}eq(failed,true)});
check('mount and teardown, no automatic reads',()=>{const r=root();let cb,unsub=0,calls=0;const m=mountSplitRecall({root:r,get:async()=>{calls++},onSessionInvalidated:f=>{cb=f;return()=>unsub++}});eq(calls,0);eq(all(r,'button').filter(x=>['Recall to Register','Partial Pickup','Combine selected orders','Transfer deposit to credit'].includes(x.textContent)&&x.disabled).length,4);cb();eq(r.children.length,0);eq(unsub,1);m.destroy();eq(unsub,1)});
check('synchronous withdrawal during registration',()=>{const r=root();let unsub=0;mountSplitRecall({root:r,get:async()=>{},onSessionInvalidated:f=>{f();return()=>unsub++}});eq(r.children.length,0);eq(unsub,1)});
check('invalid registration fails closed',()=>{const r=root();let failed=false;try{mountSplitRecall({root:r,get:async()=>{},onSessionInvalidated:()=>undefined})}catch{failed=true}eq(failed,true);eq(r.children.length,0)});
check('late search cannot redisplay after invalidation',async()=>{const r=root();let cb,resolve,calls=0;mountSplitRecall({root:r,get:()=>{calls++;return new Promise(x=>resolve=x)},onSessionInvalidated:f=>{cb=f;return()=>{}}});const input=all(r,'input')[0];input.value='Alex';all(r,'button').find(b=>b.textContent==='Search customers').listeners.click();eq(calls,1);cb();resolve({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r',complete:true,observedAt:'2026-12-03T12:00:00.000Z',data:[{customerId:'c',name:'Alex'}]}});for(let i=0;i<8;i++)await Promise.resolve();eq(r.children.length,0);eq(calls,1)});

test('generated module matches canonical Split source',()=>execFileSync(process.execPath,[fileURLToPath(new URL('../split-recall/operational/build-mount.mjs',import.meta.url)),'--check']));

check('active shared GET displays exact distinct customer options without executing anything',async()=>{
 const r=root(),paths=[];const m=mountSplitRecall({root:r,get:async path=>{paths.push(path);return {status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r',complete:true,observedAt:'2026-12-03T12:00:00.000Z',data:[{customerId:'001',name:'Alex'},{customerId:'002',name:'Alex'}]}}},onSessionInvalidated:()=>()=>{}});
 all(r,'input')[0].value='Alex';all(r,'button').find(b=>b.textContent==='Search customers').listeners.click();
 for(let i=0;i<8;i++)await Promise.resolve();
 eq(paths.length,1);eq(paths[0],'/api/hc/v1/customers/search?q=Alex&limit=100');
 eq(all(r,'option').filter(o=>o.value==='001'||o.value==='002').length,2);m.destroy();
});
check('host denial produces no customer results or fallback',async()=>{
 const r=root();let calls=0;const m=mountSplitRecall({root:r,get:async()=>{calls++;return {status:403}},onSessionInvalidated:()=>()=>{}});
 all(r,'input')[0].value='Alex';all(r,'button').find(b=>b.textContent==='Search customers').listeners.click();
 for(let i=0;i<8;i++)await Promise.resolve();
 eq(calls,1);eq(all(r,'p').some(p=>p.textContent.includes('Access denied')),true);m.destroy();
});
