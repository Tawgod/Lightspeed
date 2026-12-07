import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {pinBrowserScript} from '../shared-web/gateway-pin-browser.mjs';
const base='/HobbyCorner/private/session',session={status:'AUTHENTICATED',session:{employeeId:'42',tools:[],idleUntil:100,expiresAt:200}};
const tick=()=>new Promise(r=>setImmediate(r));
function rig(results){
 const events={},calls=[],form={hidden:true,value:'',addEventListener(k,f){events[k]=f}},field={value:''},message={textContent:''},logout={hidden:true,addEventListener(k,f){events[k]=f}};
 const elements={'#employee-pin-form':form,'#employee-pin':field,'#employee-pin-message':message,'#employee-signout':logout};
 vm.runInNewContext(pinBrowserScript,{document:{querySelector:k=>elements[k]},window:{addEventListener(k,f){events[k]=f}},fetch:async (url,options)=>{calls.push({url,method:options.method??'GET'});const r=results.shift();if(!r)throw Error('unexpected fetch');return await r}});
 return {events,calls,form,field,message,logout};
}
const response=(status,payload)=>({status,ok:status>=200&&status<300,json:async()=>payload});
test('one status request per normal navigation; restored page checks current session',async()=>{
 const x=rig([response(200,session),response(401,{status:'SESSION_REQUIRED'})]);x.events.pageshow({persisted:false});await tick();
 assert.equal(x.calls.length,1);assert.equal(x.logout.hidden,false);
 x.events.pageshow({persisted:true});await tick();assert.equal(x.calls.length,2);assert.equal(x.form.hidden,false);assert.equal(x.logout.hidden,true);
});
test('login and logout each use only their already verified mutation response',async()=>{
 const x=rig([response(401,{}),response(200,session),response(200,{status:'LOGGED_OUT'})]);await tick();x.field.value='0123';await x.events.submit({preventDefault(){}});assert.equal(x.calls.length,2);assert.equal(x.logout.hidden,false);assert.equal(x.field.value,'');
 await x.events.click();assert.deepEqual(x.calls,[{url:base,method:'GET'},{url:base+'/login',method:'POST'},{url:base+'/logout',method:'POST'}]);assert.equal(x.form.hidden,false);
});
test('409 triggers fresh status; failure never implies authentication',async()=>{
 const x=rig([response(401,{}),response(409,{}),response(200,session),response(503,{})]);await tick();x.field.value='0123';await x.events.submit({preventDefault(){}});assert.equal(x.calls.length,3);assert.equal(x.logout.hidden,false);x.events.pageshow({persisted:true});await tick();assert.equal(x.logout.hidden,true);assert.equal(x.form.hidden,true);
});
test('ordinary pageshow and overlapping restored status do not duplicate in-flight request',async()=>{
 let finish;const x=rig([new Promise(r=>finish=r)]);x.events.pageshow({persisted:false});x.events.pageshow({persisted:true});x.events.pageshow({persisted:true});assert.equal(x.calls.length,1);finish(response(200,session));await tick();assert.equal(x.logout.hidden,false);
});
console.log('HC_PIN_BROWSER_CSP_SHA256 '+createHash('sha256').update(pinBrowserScript).digest('base64'));
