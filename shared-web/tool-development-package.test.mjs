import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {createToolDevelopmentServer,createSharedToolSession} from './tool-development-package.mjs';
const html='<!doctype html><h1>Fictional scanner owner development</h1><script>document.body.dataset.ready="yes"</script>';
const mount={routeId:'scanner',owner:'Scanner',sourceRevision:'a'.repeat(40),mode:'fictional-only',html,sha256:createHash('sha256').update(html).digest('hex'),scriptHashes:[createHash('sha256').update('document.body.dataset.ready="yes"').digest('base64')]};
for(const basePath of ['/HobbyCorner',''])test('package serves accepted shell plus owner development mount '+basePath,async t=>{
 const server=createToolDevelopmentServer({fixtureOnly:true,basePath,ownerMounts:[mount]});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const get=p=>fetch('http://127.0.0.1:'+server.address().port+basePath+p);
 const d=await(await get('/portal-api/v1/routes')).json();
 for(const id of ['settings','products','orders','receiving','timeclock','attendance','inventory','scanner']){const r=d.routes.find(v=>v.id===id);assert.equal(r.state,'interactive-preview');assert.equal((await get(r.path)).status,200)}
 const frame=await get('/portal-assets/scanner/frame.html');assert.match(await frame.text(),/Fictional scanner/);assert.match(frame.headers.get('content-security-policy'),/connect-src 'none'/);assert.match(frame.headers.get('content-security-policy'),/sandbox allow-scripts/);assert.equal((await get('/api/hc/v1/products/P')).status,503);assert.equal((await get('/private/session')).status,404);
});
test('fixture-only, allocation, duplicate and exact artifact integrity required',()=>{assert.throws(()=>createToolDevelopmentServer());assert.throws(()=>createToolDevelopmentServer({fixtureOnly:true,ownerMounts:[mount,mount]}));assert.throws(()=>createToolDevelopmentServer({fixtureOnly:true,ownerMounts:[{...mount,owner:'unknown'}]}));assert.throws(()=>createToolDevelopmentServer({fixtureOnly:true,ownerMounts:[{...mount,sha256:'0'.repeat(64)}]}));assert.equal(typeof createSharedToolSession,'function')});
