import test from 'node:test';import assert from 'node:assert/strict';import {createCommissioningDashboard,startCommissioningDashboard} from './commissioning-dashboard.mjs';
import {routes} from './portal.mjs';
for(const basePath of ['/HobbyCorner',''])test('actual data-free dashboard and employee home '+basePath,async t=>{
 const server=createCommissioningDashboard({basePath});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const get=(path,opts)=>fetch('http://127.0.0.1:'+server.address().port+path,{redirect:'manual',...opts});
 const home=await get(basePath+'/');assert.equal(home.status,200);const html=await home.text();
 for(const label of ['Tool Dashboard','Product Manager','Inventory Counting','Special Orders','Preorders','Receiving','Avery &amp; Shelf Labels','Split / Recall','Settings','Employee Home'])assert.ok(html.includes(label),label);
 assert.match(html,/No live data is displayed/);assert.doesNotMatch(html,/<form|name="pin"|Fixture kit|fictional employee|<script|up\.railway\.app/i);
 assert.match(html,/<link rel="canonical" href="https:\/\/timcorp-projects\.com\/HobbyCorner\/">/);
 assert.match(home.headers.get('x-robots-tag'),/noindex/);
 assert.equal((await get(basePath+'/',{method:'HEAD'})).status,200);
 assert.equal(await (await get(basePath+'/',{method:'HEAD'})).text(),'');
 assert.match(home.headers.get('content-security-policy'),/default-src 'none'/);assert.equal(home.headers.get('cache-control'),'no-store');assert.equal(home.headers.get('set-cookie'),null);
 const employee=await(await get(basePath+'/employee/')).text();assert.match(employee,/Employee Home/);assert.match(employee,/Timeclock/);assert.match(employee,/<link rel="canonical" href="https:\/\/timcorp-projects\.com\/HobbyCorner\/employee\/">/);assert.equal((await get(basePath+'/employee')).headers.get('location'),basePath+'/employee/');assert.doesNotMatch(employee,/Product Manager/);
 assert.equal((await get(basePath+'/portal-assets/portal.css')).status,200);
 assert.equal((await get('/healthz')).status,200);assert.equal((await get('/readyz')).status,503);
 for(const p of ['/private/session','/private/session/roster','/api/hc/v1/products/P','/tools/product-manager/','/admin/settings/','/downloads/chrome-addon/a.zip'])assert.equal((await get(basePath+p)).status,503,p);
 assert.equal((await get(basePath+'/private/session/login',{method:'POST',body:'{}'})).status,405);
 assert.equal((await get(basePath+'/portal-assets/portal.css?x=1')).status,404);assert.equal((await get(basePath+'/unknown')).status,404);
 if(basePath){assert.equal((await get(basePath)).headers.get('location'),basePath+'/');assert.equal((await get('/')).status,404)}
});
test('startup denies old/mixed/unknown target and enabled operational flag',()=>{const env={RAILWAY_PROJECT_ID:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',RAILWAY_ENVIRONMENT_ID:'64f32196-52c6-4f42-a299-406e181adde8',HC_PRIVATE_PRODUCT_READ_ENABLED:'false',PORT:'8080'};for(const overrides of [{RAILWAY_PROJECT_ID:'c9c7d020-6fce-4b53-b308-8e7034c0b046'},{RAILWAY_ENVIRONMENT_ID:'7efa9be9-b138-4d1b-872e-9ebba461c5fe'},{HC_PRIVATE_PRODUCT_READ_ENABLED:'true'},{HC_PRIVATE_PRODUCT_READ_ENABLED:undefined},{PORT:'0'},{HC_PUBLIC_BASE_PATH:''},{HC_PUBLIC_BASE_PATH:'/preview'}])assert.throws(()=>startCommissioningDashboard({...env,...overrides}));assert.throws(()=>createCommissioningDashboard({basePath:'//bad'}))});

test('every allocated tool and employee route is reserved under the canonical prefix and closed until admission',async t=>{
 const basePath='/HobbyCorner',server=createCommissioningDashboard({basePath});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const origin='http://127.0.0.1:'+server.address().port;
 const ids=new Set(),paths=new Set();
 for(const r of routes){
  assert.ok(!ids.has(r.id)&&!paths.has(r.path));ids.add(r.id);paths.add(r.path);
  assert.match(r.path,/^\/(?:[a-z0-9-]+\/)*$/);
  const canonical=new URL(basePath+r.path,'https://timcorp-projects.com');
  assert.equal(canonical.origin,'https://timcorp-projects.com');
  assert.equal(canonical.pathname,basePath+r.path);
  const reply=await fetch(origin+canonical.pathname,{redirect:'manual'});
  assert.equal(reply.status,['home','employee','split'].includes(r.id)?200:503,r.id);
  assert.equal(reply.headers.get('set-cookie'),null);
  assert.equal((await fetch(origin+canonical.pathname,{method:'HEAD',redirect:'manual'})).status,reply.status,r.id);
  if(!['home','employee'].includes(r.id))assert.equal((await fetch(origin+canonical.pathname,{method:'POST',body:'{}'})).status,405,r.id);
 }
 assert.equal(ids.size,routes.length);
 t.diagnostic('Reserved '+routes.length+' canonical paths; dashboard, Employee Home and data-free Split shell enabled');
});

test('Split shell exact static routes only, no authentication or data fallback',async t=>{
 const server=createCommissioningDashboard();await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const origin='http://127.0.0.1:'+server.address().port,base='/HobbyCorner',p=base+'/tools/split-recall/';
 const get=(path,opts)=>fetch(origin+path,{redirect:'manual',...opts});
 const h=await get(p);assert.equal(h.status,200);assert.match(h.headers.get('content-security-policy'),/connect-src 'none'/);assert.equal(h.headers.get('set-cookie'),null);assert.equal(h.headers.get('cache-control'),'no-store');
 const html=await h.text();assert.match(html,/id="hc-split-root"/);assert.match(html,/assets\/operational\/shell-entry.mjs/);assert.doesNotMatch(html,/employee-pin-form|name="pin"|<script>/);
 assert.equal((await get(p.slice(0,-1))).headers.get('location'),p);
 for(const name of ['shell-entry.mjs','shell.mjs','shared-review.generated.mjs','shell.css']){
  const u=p+'assets/operational/'+name,r=await get(u);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),name.endsWith('.css')?/text\/css/:/text\/javascript/);assert.ok((await r.text()).length>0);const head=await get(u,{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
 }
 for(const path of [p+'api/hc/v1/customers/search',p+'assets/operational/entry.mjs',p+'assets/operational/mount.mjs',base+'/private/session'])assert.equal((await get(path)).status,503,path);
 assert.equal((await get(p+'?x=1')).status,404);assert.equal((await get(p,{method:'POST',body:'{}'})).status,405);assert.match(await(await get(base+'/')).text(),/href="\/HobbyCorner\/tools\/split-recall\/"/);
});
