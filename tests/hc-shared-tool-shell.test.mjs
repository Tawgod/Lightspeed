import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
import {sharedToolSessionScript,sharedToolSessionHash} from '../shared-web/tool-session-shell.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
test('ten reviewed shells use exact common script; Scanner uses exact shared client in one local-review lifecycle',()=>{
 const m=createPublicMounts();let n=0;for(const [path,x] of m){
  if(x.body.includes('data-hc-tool-session=')){n++;assert.equal(x.type,'text/html');assert.ok(x.body.includes('<script type="module">'+sharedToolSessionScript+'</script>'));assert.ok(x.csp.includes(sharedToolSessionHash));assert.ok(x.csp.includes('connect-src https://timcorp-projects.com/HobbyCorner/private/session'));assert.ok(!x.csp.includes('unsafe-inline'));const meta=x.body.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)">/i);if(meta)assert.ok(meta[1].includes(sharedToolSessionHash)&&meta[1].includes('connect-src https://timcorp-projects.com/HobbyCorner/private/session'))}
  else if(path==='/tools/product-scanner/'){
   assert.match(x.body,/data-hc-scanner-session/);assert.doesNotMatch(x.body,/data-hc-tool-session=/);
   const script=x.body.match(/<script>([\s\S]*?)<\/script>/)[1];
   assert.ok(x.csp.includes("'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));
   assert.ok(x.csp.includes('connect-src https://timcorp-projects.com/HobbyCorner/private/session'));
   assert.match(script,/releaseOperations:\[\],localDocumentReview:true/);
   assert.equal(createHash('sha256').update(x.body).digest('hex'),'416de47c81ffa510be43ab75cd2cf1292cf39955ad6a1de8813f4be9df7cc91e');
  }else if(x.type==='text/html')assert.equal(path,'/tools/labels/');
 }
 assert.equal(n,10);assert.equal(sharedToolSessionHash,"'sha256-"+createHash('sha256').update(sharedToolSessionScript).digest('base64')+"'");
});
test('live contract presentation uses one passive session request, never PIN or operation',async()=>{
 for(const [status,tools,expected] of [[200,[],'Signed in. Tool access is not assigned.'],[200,['products'],'Shared PIN session active. Tool access assigned; live business connections remain separate.'],[401,[],'Sign in on the Hobby Corner dashboard.'],[403,[],'This computer is not authorized.']]){
  const message={textContent:''},events={},calls=[];const banner={getAttribute:()=> 'products',querySelector:()=>message};
  vm.runInNewContext(sharedToolSessionScript.replace(/^export /gm,''),{document:{querySelector:()=>banner},addEventListener:(k,f)=>events[k]=f,fetch:async(p,o)=>{calls.push([p,o.method??'GET']);return {status,ok:status===200,json:async()=>({status:'AUTHENTICATED',session:{employeeId:'7',tools,idleUntil:Date.now()+600000,expiresAt:Date.now()+900000}})}},setTimeout,clearTimeout});
  await tick();assert.equal(message.textContent,expected);assert.deepEqual(calls,[['/HobbyCorner/private/session','GET']]);events.pageshow({persisted:false});await tick();assert.equal(calls.length,1);events.pagehide();events.pageshow({persisted:true});await tick();assert.equal(calls.length,2);events.pagehide();
 }
});
