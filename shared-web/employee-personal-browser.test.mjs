import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {employeePersonalScript} from './employee-personal-browser.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
function harness({reply}={}){
 const events={},calls=[],timers=new Map();let timerId=0,now=1000000;
 const node=()=>({hidden:false,disabled:false,value:'',textContent:'',events:{},addEventListener(name,fn){this.events[name]=fn},reportValidity(){return true}});
 const nodes=Object.fromEntries(['hc-personal-pin-form','hc-personal-pin','hc-personal-message','hc-personal-content','hc-personal-name','hc-personal-lock'].map(k=>[k,node()]));
 const button=node(),form=nodes['hc-personal-pin-form'],input=nodes['hc-personal-pin'],content=nodes['hc-personal-content'],name=nodes['hc-personal-name'];form.querySelector=()=>button;content.hidden=true;
 const result=(status,body)=>({ok:status>=200&&status<300,status,json:async()=>body});
 const fetch=async(path,options)=>{calls.push({path,options});if(path.endsWith('/logout'))return result(200,{status:'LOGGED_OUT'});return reply?reply({path,options,result,now}):result(200,{status:'UNLOCKED',expiresAt:now+900000,employee:{name:'Verified employee'}})};
 runInNewContext(employeePersonalScript,{document:{getElementById:id=>nodes[id]},window:{addEventListener:(e,f)=>events[e]=f},fetch,AbortSignal,Date:{now:()=>now},setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId},clearTimeout:id=>timers.delete(id)});
 return {nodes,form,input,content,name,calls,timers,events,button,submit:()=>form.events.submit({preventDefault(){}}),lock:()=>nodes['hc-personal-lock'].events.click(),advance:ms=>now+=ms};
}
test('same four-digit PIN including leading zero; identity only from server; deadline capped at ten minutes; exit clears',async()=>{
 const h=harness();await tick();assert.equal(h.button.disabled,false);assert.equal(h.content.hidden,true);
 h.input.value='0123';await h.submit();assert.equal(h.content.hidden,false);assert.equal(h.name.textContent,'Verified employee');assert.equal(h.input.value,'');
 assert.deepEqual(JSON.parse(h.calls.find(x=>x.path.endsWith('/unlock')).options.body),{pin:'0123'});
 assert.equal(h.calls.some(x=>x.path==='/HobbyCorner/private/session/login'),false);
 assert.equal([...h.timers.values()][0].ms,600000);
 h.events.pagehide();assert.equal(h.content.hidden,true);assert.equal(h.name.textContent,'');assert.equal(h.form.hidden,false);
});
test('rejected PIN remains locked and no identity retained',async()=>{
 const h=harness({reply:({result})=>result(401,{status:'NOT_VERIFIED'})});await tick();h.input.value='0123';await h.submit();assert.equal(h.content.hidden,true);assert.equal(h.name.textContent,'');assert.equal(h.input.value,'');
});
test('late response after leaving cannot disclose identity',async()=>{
 let finish;const h=harness({reply:({result,now})=>new Promise(r=>finish=()=>r(result(200,{status:'UNLOCKED',expiresAt:now+600000,employee:{name:'Must not appear'}})))});await tick();h.input.value='0123';const pending=h.submit();await tick();h.events.pagehide();finish();await pending;assert.equal(h.content.hidden,true);assert.equal(h.name.textContent,'');assert.ok(h.calls.filter(x=>x.path.endsWith('/logout')).length>=2);
});
test('expiry clears identity and returns to same PIN entry',async()=>{
 const h=harness();await tick();h.input.value='0123';await h.submit();[...h.timers.values()][0].fn();assert.equal(h.content.hidden,true);assert.equal(h.name.textContent,'');assert.equal(h.form.hidden,false);
});