import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCommissioningDashboard} from './commissioning-dashboard.mjs';
const shell=readFileSync(new URL('./scanner-shell.html',import.meta.url),'utf8');
test('exact public Scanner mount, GET HEAD only, no protected fallback',async t=>{
 const server=createCommissioningDashboard({scannerShell:shell});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const get=(p,o)=>fetch('http://127.0.0.1:'+server.address().port+p,{redirect:'manual',...o});
 const route='/HobbyCorner/tools/product-scanner/';
 const home=await(await get('/HobbyCorner/')).text();assert.match(home,/href="\/HobbyCorner\/tools\/product-scanner\/">Open Product Scanner/);
 const reply=await get(route);assert.equal(reply.status,200);assert.equal(await reply.text(),shell);assert.equal(reply.headers.get('set-cookie'),null);assert.equal(reply.headers.get('cache-control'),'no-store');assert.match(reply.headers.get('content-security-policy'),/script-src 'none'; style-src 'sha256-x8V\/\+8zDr8K54sFaktYRWC36RPu6P7JW\/7DjjwJaOlg='; connect-src 'none'/);
 const head=await get(route,{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');assert.equal((await get(route.slice(0,-1))).headers.get('location'),route);
 for(const p of [route+'api/hc/v1/catalog/lookup',route+'assets/mount.mjs','/HobbyCorner/private/session','/HobbyCorner/tools/product-manager/','/readyz'])assert.equal((await get(p)).status,503,p);
 assert.equal((await get(route+'?x=1')).status,404);assert.equal((await get(route,{method:'POST',body:'{}'})).status,405);
});
test('digest mismatch, root mount and protected handler denial',async t=>{
 assert.throws(()=>createCommissioningDashboard({scannerShell:shell+'x'}));assert.throws(()=>createCommissioningDashboard({basePath:'',scannerShell:shell}));
 const route='/HobbyCorner/tools/product-scanner/';
 const pinRuntime={close:async()=>{},handle:async(req,res)=>{if(req.url!==route)return false;res.writeHead(403);res.end('Denied');return true;}};
 const server=createCommissioningDashboard({scannerShell:shell,pinRuntime});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const reply=await fetch('http://127.0.0.1:'+server.address().port+route);assert.equal(reply.status,403);assert.equal(await reply.text(),'Denied');
});
