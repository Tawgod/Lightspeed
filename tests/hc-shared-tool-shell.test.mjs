import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
import {sharedToolSessionScript,sharedToolSessionHash,sharedToolUiStyle,sharedToolUiStyleHash} from '../shared-web/tool-session-shell.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
test('all mounted HTML pages share the visual frame; employee sessions, labels and Owner controls remain distinct',()=>{
 const mounts=createPublicMounts();let frames=0,sessions=0;
 for(const [path,x] of mounts){
  if(x.type!=='text/html'){assert.ok(!x.body.includes('data-hc-shared-ui='));continue}
  frames++;assert.ok(x.body.includes('data-hc-shared-ui="2"'));assert.ok(x.body.includes('<style>'+sharedToolUiStyle+'</style>'));assert.ok(x.csp.includes(sharedToolUiStyleHash));assert.ok(!x.csp.includes('unsafe-inline'));
  if(x.body.includes('data-hc-tool-session=')){sessions++;assert.ok(x.body.includes('<script type="module">'+sharedToolSessionScript+'</script>'));assert.ok(x.csp.includes(sharedToolSessionHash));assert.ok(x.csp.includes('connect-src https://timcorp-projects.com/HobbyCorner/private/session'))}
  else{assert.ok(['/tools/labels/','/admin/settings/'].includes(path));assert.ok(!x.csp.includes(sharedToolSessionHash));if(path==='/tools/labels/')assert.ok(x.csp.includes("connect-src 'none'"));else assert.ok(x.csp.includes('/private/security/role/confirm'))}
  const meta=x.body.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)">/i);if(meta)assert.ok(meta[1].includes(sharedToolUiStyleHash));
 }
 assert.equal(frames,15);assert.equal(sessions,14);assert.equal(sharedToolSessionHash,"'sha256-"+createHash('sha256').update(sharedToolSessionScript).digest('base64')+"'");
 const pm=mounts.get('/tools/product-manager/');assert.ok(pm.body.includes('mount.mountProductManager({root,get:session.get,mutate:session.mutate,mutationStatus:session.mutationStatus,onSessionInvalidated:session.onSessionInvalidated})'));assert.ok(pm.csp.includes('https://timcorp-projects.com/HobbyCorner/tools/product-manager/api/hc/v1/'));
 for(const slug of ['product-manager','product-scanner','inventory-counting']){const x=mounts.get('/tools/'+slug+'/');assert.ok(x.body.includes('data-hc-tool-session=\"'+({ 'product-manager':'products','product-scanner':'scanner','inventory-counting':'count' }[slug])+'\"'));assert.ok(x.csp.includes('https://timcorp-projects.com/HobbyCorner/tools/'+slug+'/api/hc/v1/'));}
 assert.ok(mounts.get('/tools/special-orders/').csp.includes('https://timcorp-projects.com/HobbyCorner/tools/special-orders/api/hc/v1/'));assert.ok(!mounts.get('/tools/special-orders/').csp.includes('/tools/product-manager/api/hc/v1/'));
});
test('one session snapshot feeds the assigned tool; denied tools stay inert',async()=>{
 const scenarios=[
  {status:200,tools:[],message:'Signed in · Tool access is not assigned.',ready:0},
  {status:200,tools:['products'],message:'Tool access assigned',ready:1},
  {status:401,tools:[],message:'Sign in using the PIN in the header.',ready:0},
  {status:403,tools:[],message:'Shared employee sign-in unavailable.',ready:0}
 ];
 for(const scenario of scenarios){
  const message={textContent:''},events={},calls=[],ready=[];const banner={getAttribute:()=> 'products',querySelector:p=>p==='[role=status]'?message:null};
  const window={dispatchEvent:e=>ready.push(e.detail)};class CustomEvent{constructor(type,{detail}){this.type=type;this.detail=detail}}
  const body={status:'AUTHENTICATED',session:{employeeId:'7',tools:scenario.tools,idleUntil:Date.now()+600000,expiresAt:Date.now()+900000}};
  vm.runInNewContext(sharedToolSessionScript.replace(/^export /gm,''),{document:{querySelector:q=>q==='[data-hc-tool-session]'?banner:null},window,location:{pathname:'/HobbyCorner/tools/product-manager/'},CustomEvent,Response,addEventListener:(k,f)=>events[k]=f,fetch:async(p,o)=>{calls.push([p,o.method??'GET']);return {status:scenario.status,ok:scenario.status===200,json:async()=>body}},setTimeout,clearTimeout});
  events['hc:header-session']({detail:{status:scenario.status,body}});await tick();
  assert.equal(message.textContent,scenario.message);assert.deepEqual(calls,[]);assert.equal(ready.length,scenario.ready);if(ready.length)assert.equal(typeof ready[0].get,'function');events.pagehide();
 }
});
