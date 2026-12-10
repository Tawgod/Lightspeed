import test from 'node:test';import assert from 'node:assert/strict';import {createPinOnlyPresentation} from './pin-only-presentation.mjs';
test('PIN-only shell exposes literal Core-owned routes, not a session or provider',()=>{
 const web=createPinOnlyPresentation(),p=web.presentation;
 assert.deepEqual(p.paths.filter(x=>!x.startsWith('/tools/')).sort(),['/','/login.js','/private.css']);
 const root=p.render({path:'/',tool:null});assert.match(root,/Employee PIN sign-in/);assert.match(root,/Business data, writes and provider operations are unavailable/);
 assert.equal(p.render({path:'/',tool:'products'}),null);
 for(const [tool,slug] of [['products','product-manager'],['scanner','product-scanner'],['count','inventory-counting']]){
  const asset='/tools/'+slug+'/assets/shared/tool-session-client.mjs';
  assert.ok(p.paths.includes(asset));assert.match(p.render({path:asset,tool}),/createSharedToolSession/);assert.equal(p.render({path:asset,tool:null}),null);assert.equal(p.render({path:asset+'?x=1',tool}),null);
  let status,headers,body;web.renderTool({tool,res:{writeHead(s,h){status=s;headers=h},end(v){body=v}}});assert.equal(status,200);assert.equal(headers['Cache-Control'],'no-store');assert.match(body,/PIN-only release does not enable business operations/);
 }
 for(const path of ['/private/session','/api/hc/v1/products/P','/tools/split-recall/mount.js'])assert.equal(p.render({path,tool:null}),null);
 let denied;web.renderTool({tool:'unknown',res:{writeHead(s){denied=s},end(){}}});assert.equal(denied,404);
});
