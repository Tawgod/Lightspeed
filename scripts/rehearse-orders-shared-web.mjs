// Run only after installing the verified @hobby-corner/shared-web alpha.2
// local tarball. No real data, credentials, shared storage or operational calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createToolDevelopmentServer} from '@hobby-corner/shared-web';
import {reviewedGeneralPreorderMount} from '../orders-web-fixture-mount.mjs';
const mount=reviewedGeneralPreorderMount();
for(const basePath of ['', '/HobbyCorner'])test('shared Web fixture mount '+(basePath||'/'),async()=>{
 const server=createToolDevelopmentServer({fixtureOnly:true,basePath,ownerMounts:[mount]});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const origin='http://127.0.0.1:'+server.address().port, get=(p,o)=>fetch(origin+basePath+p,{redirect:'manual',...o});
 try{
  const page=await get('/tools/preorders/');assert.equal(page.status,200);const html=await page.text();assert.ok(html.includes('sandbox="allow-scripts"'));assert.ok(html.includes(basePath+'/portal-assets/preorders/frame.html'));
  const frame=await get('/portal-assets/preorders/frame.html');assert.equal(frame.status,200);assert.equal(await frame.text(),mount.html);assert.ok(frame.headers.get('content-security-policy').includes('connect-src \'none\''));assert.ok(frame.headers.get('content-security-policy').includes("'sha256-"+mount.scriptHashes[0]+"'"));
  for(const route of ['/tools/special-orders/','/tools/receiving/'])assert.equal((await get(route)).status,200);
  assert.equal((await get('/api/hc/v1/orders')).status,503);assert.equal((await get('/login')).status,503);assert.equal((await get('/tools/preorders/',{method:'POST'})).status,405);
  const r=await (await get('/portal-api/v1/routes')).json();assert.equal(r.mode,'fictional-only');assert.equal(r.routes.find(x=>x.id==='preorders').navigable,true);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('package rejects nonfictional, wrong-owner, tampered and duplicate descriptors',()=>{for(const m of [{...mount,mode:'actual'},{...mount,owner:'Other'},{...mount,html:mount.html+' '},mount]){const mounts=m===mount?[m,m]:[m];assert.throws(()=>createToolDevelopmentServer({fixtureOnly:true,ownerMounts:mounts}));}assert.throws(()=>createToolDevelopmentServer({fixtureOnly:false,ownerMounts:[mount]}));});
