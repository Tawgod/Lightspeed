import test from 'node:test';
import assert from 'node:assert/strict';
import {startSplitRecallPage} from './page.mjs';
function setup(check=async()=>true){
 const listeners=new Set(), calls=[], status={}, root={hidden:false,children:['old'],replaceChildren(...v){this.children=v}};
 const events=()=>({handlers:new Map(),addEventListener(k,v){this.handlers.set(k,v)},removeEventListener(k,v){if(this.handlers.get(k)===v)this.handlers.delete(k)}});
 const signOut=events(),pageTarget=events();
 const client={check,get:async()=>{calls.push('get')},onSessionInvalidated(fn){listeners.add(fn);return()=>listeners.delete(fn)},schedule(){calls.push('schedule')},invalidate(){calls.push('invalidate');for(const f of [...listeners])f()},async logout(){calls.push('logout');this.invalidate()}};
 const mount=({root,get,onSessionInvalidated})=>{assert.equal(get,client.get);assert.equal(onSessionInvalidated,client.onSessionInvalidated);calls.push('mount');root.children=['review'];return {destroy(){calls.push('destroy')}}};
 const args={root,status,client,mount,signOut,pageTarget,back:()=>calls.push('back')};return {args,calls,listeners,root,status,client,signOut,pageTarget};
}
test('approved session mounts review with shared adapters, schedules currentness',async()=>{const s=setup();const p=await startSplitRecallPage(s.args);assert.equal(p.ready,true);assert.deepEqual(s.calls,['mount','schedule']);assert.deepEqual(s.root.children,['review']);assert.equal(s.root.hidden,false);p.destroy();assert.equal(s.root.hidden,true);assert.equal(s.listeners.size,0);assert.equal(s.signOut.handlers.size,0);assert.equal(s.pageTarget.handlers.size,0);assert.equal(s.calls.filter(v=>v==='destroy').length,1)});
test('denied session never mounts or schedules',async()=>{const s=setup(async()=>false);const p=await startSplitRecallPage(s.args);assert.equal(p.ready,false);assert.deepEqual(s.calls,[]);assert.equal(s.root.hidden,true);assert.equal(s.listeners.size,0)});
test('withdrawal during delayed check never mounts',async()=>{let resolve;const s=setup(()=>new Promise(r=>resolve=r));const pending=startSplitRecallPage(s.args);s.client.invalidate();resolve(true);const p=await pending;assert.equal(p.ready,false);assert.deepEqual(s.calls,['invalidate']);assert.deepEqual(s.root.children,[])});
test('already invalid session synchronously withdraws, unregisters listener',async()=>{const s=setup();let stops=0;s.client.onSessionInvalidated=fn=>{fn();return()=>stops++};const p=await startSplitRecallPage(s.args);assert.equal(p.ready,false);assert.equal(stops,1);assert.deepEqual(s.calls,[])});
test('session withdrawal after mount clears sensitive DOM',async()=>{const s=setup();await startSplitRecallPage(s.args);s.client.invalidate();assert.deepEqual(s.root.children,[]);assert.equal(s.root.hidden,true);assert.equal(s.listeners.size,0);assert.equal(s.calls.filter(v=>v==='destroy').length,1)});
test('sign out invokes the shared client, clears review and returns',async()=>{const s=setup();await startSplitRecallPage(s.args);await s.signOut.handlers.get('click')();assert.ok(s.calls.includes('logout'));assert.equal(s.calls.at(-1),'back');assert.equal(s.root.hidden,true)});
test('pagehide invokes shared invalidation',async()=>{const s=setup();await startSplitRecallPage(s.args);s.pageTarget.handlers.get('pagehide')();assert.ok(s.calls.includes('invalidate'));assert.equal(s.root.hidden,true)});
test('failed mount fails closed',async()=>{const s=setup();s.args.mount=()=>{s.root.children=['partial'];throw Error('mount failed')};await assert.rejects(startSplitRecallPage(s.args),/mount failed/);assert.deepEqual(s.root.children,[]);assert.equal(s.listeners.size,0)});
