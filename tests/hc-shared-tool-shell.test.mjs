import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
import {sharedToolSessionScript,sharedToolSessionHash,sharedToolUiStyle,sharedToolUiStyleHash} from '../shared-web/tool-session-shell.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
test('all twelve HTML tools share visual frame, ten employee sessions; labels and Owner remain distinct',()=>{
 const mounts=createPublicMounts();let frames=0,sessions=0;
 for(const [path,x] of mounts){
  if(x.type!=='text/html'){assert.ok(!x.body.includes('data-hc-shared-ui='));continue}
  frames++;assert.ok(x.body.includes('data-hc-shared-ui="1"'));assert.ok(x.body.includes('<style>'+sharedToolUiStyle+'</style>'));assert.ok(x.csp.includes(sharedToolUiStyleHash));assert.ok(!x.csp.includes('unsafe-inline'));
  if(x.body.includes('data-hc-tool-session=')){sessions++;assert.ok(x.body.includes('<script type="module">'+sharedToolSessionScript+'</script>'));assert.ok(x.csp.includes(sharedToolSessionHash));assert.ok(x.csp.includes('connect-src https://timcorp-projects.com/HobbyCorner/private/session'))}
  else{assert.ok(['/tools/labels/','/admin/settings/'].includes(path));assert.ok(x.csp.includes("connect-src 'none'"));assert.ok(!x.csp.includes(sharedToolSessionHash))}
  const meta=x.body.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)">/i);if(meta)assert.ok(meta[1].includes(sharedToolUiStyleHash));
 }
 assert.equal(frames,12);assert.equal(sessions,10);assert.equal(sharedToolSessionHash,"'sha256-"+createHash('sha256').update(sharedToolSessionScript).digest('base64')+"'");
 const pm=mounts.get('/tools/product-manager/');assert.ok(pm.body.includes('mount.mountProductManager({root,get:session.get,onSessionInvalidated:session.onSessionInvalidated})'));assert.ok(pm.csp.includes('https://timcorp-projects.com/HobbyCorner/tools/product-manager/api/hc/v1/'));
 for(const slug of ['product-manager','product-scanner','inventory-counting']){const x=mounts.get('/tools/'+slug+'/');assert.ok(x.body.includes('data-hc-alpha-catalog>'));assert.ok(x.csp.includes('https://timcorp-projects.com/HobbyCorner/tools/'+slug+'/api/hc/v1/'));}
 for(const slug of ['product-manager','product-scanner','special-orders']){const x=mounts.get('/tools/'+slug+'/');assert.ok(x.body.includes('data-hc-alpha-write>'));assert.ok(x.csp.includes('https://timcorp-projects.com/HobbyCorner/tools/'+slug+'/api/hc/v1/'));}
 assert.ok(!mounts.get('/tools/inventory-counting/').body.includes('data-hc-alpha-write>'));assert.ok(!mounts.get('/tools/receiving/').csp.includes('/api/hc/v1/'));
});
test('one passive session request, assigned PM receives protected GET port, all denied states remain inert',async()=>{
 for(const [status,tools,expected] of [[200,[],'Signed in. Tool access is not assigned.'],[200,['products'],'Signed in · Tool access assigned'],[401,[],'Sign in on the Hobby Corner dashboard.'],[403,[],'Shared sign-in denied.']]){
  const message={textContent:''},events={},calls=[],ready=[];const banner={getAttribute:()=> 'products',querySelector:p=>p==='[role=status]'?message:null};
  const window={dispatchEvent:e=>ready.push(e.detail)};class CustomEvent{constructor(type,{detail}){this.type=type;this.detail=detail}}
  vm.runInNewContext(sharedToolSessionScript.replace(/^export /gm,''),{document:{querySelector:q=>q==='[data-hc-tool-session]'?banner:null},window,CustomEvent,addEventListener:(k,f)=>events[k]=f,fetch:async(p,o)=>{calls.push([p,o.method??'GET']);return {status,ok:status===200,json:async()=>({status:'AUTHENTICATED',session:{employeeId:'7',tools,idleUntil:Date.now()+600000,expiresAt:Date.now()+900000}})}},setTimeout,clearTimeout});
  await tick();assert.equal(message.textContent,expected);assert.deepEqual(calls,[['/HobbyCorner/private/session','GET']]);assert.equal(ready.length,tools.includes('products')?1:0);if(ready.length)assert.equal(typeof ready[0].get,'function');events.pageshow({persisted:false});await tick();assert.equal(calls.length,1);events.pagehide();events.pageshow({persisted:true});await tick();assert.equal(calls.length,2);events.pagehide();
 }
});
