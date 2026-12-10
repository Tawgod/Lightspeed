import test from 'node:test';import assert from 'node:assert/strict';import {createCommissioningDashboard,startCommissioningDashboard} from './commissioning-dashboard.mjs';
import {routes} from './portal.mjs';
import {publicPagePaths,createPublicMounts} from './public-mounts.mjs';
import {createHash} from 'node:crypto';const requireHash=x=>createHash('sha256').update(x).digest('hex');
for(const basePath of ['/HobbyCorner',''])test('actual data-free dashboard and employee home '+basePath,async t=>{
 const server=createCommissioningDashboard({basePath});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const get=(path,opts)=>fetch('http://127.0.0.1:'+server.address().port+path,{redirect:'manual',...opts});
 const home=await get(basePath+'/');assert.equal(home.status,200);const html=await home.text();
 for(const label of ['Tool Dashboard','Product Manager','Inventory Counting','Special Orders','Avery &amp; Shelf Labels','Split / Recall','Employee Home'])assert.ok(html.includes(label),label);
 assert.match(html,/Shared workspace for Hobby Corner store operations/);assert.doesNotMatch(html,/href="\/HobbyCorner\/tools\/(?:preorders|gw-preorders|receiving)\//);assert.doesNotMatch(html,/<form|name="pin"|Fixture kit|fictional employee|up\.railway\.app/i);
 assert.match(html,/<link rel="canonical" href="https:\/\/timcorp-projects\.com\/HobbyCorner\/">/);
 assert.match(home.headers.get('x-robots-tag'),/noindex/);
 assert.equal((await get(basePath+'/',{method:'HEAD'})).status,200);
 assert.equal(await (await get(basePath+'/',{method:'HEAD'})).text(),'');
 assert.match(home.headers.get('content-security-policy'),/default-src 'none'/);assert.equal(home.headers.get('cache-control'),'no-store');assert.equal(home.headers.get('set-cookie'),null);
 const employee=await(await get(basePath+'/employee/')).text();assert.match(employee,/Employee Home/);assert.match(employee,/Timeclock/);assert.match(employee,/<link rel="canonical" href="https:\/\/timcorp-projects\.com\/HobbyCorner\/employee\/">/);assert.equal((await get(basePath+'/employee')).headers.get('location'),basePath+'/employee/');assert.equal(employee.includes('href="/HobbyCorner/tools/product-manager/'),false);
 assert.equal((await get(basePath+'/portal-assets/portal.css')).status,200);
 assert.equal((await get('/healthz')).status,200);assert.equal((await get('/readyz')).status,503);
 for(const p of ['/private/session','/private/session/roster','/api/hc/v1/products/P','/tools/product-manager/api/hc/v1/products/P','/admin/settings/api/secret','/downloads/chrome-addon/a.zip'])assert.equal((await get(basePath+p)).status,503,p);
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
  const expectedStatus=(['home','employee'].includes(r.id)||publicPagePaths.includes(r.path))?200:r.id==='admin'?308:503;assert.equal(reply.status,expectedStatus,r.id);if(r.id==='admin')assert.equal(reply.headers.get('location'),basePath+'/admin/settings/');
  assert.equal(reply.headers.get('set-cookie'),null);
  assert.equal((await fetch(origin+canonical.pathname,{method:'HEAD',redirect:'manual'})).status,reply.status,r.id);
  if(!['home','employee'].includes(r.id))assert.equal((await fetch(origin+canonical.pathname,{method:'POST',body:'{}'})).status,405,r.id);
 }
 assert.equal(ids.size,routes.length);
 t.diagnostic('Reserved '+routes.length+' canonical paths; 12 owner-reviewed public mounts; protected operations disabled');
});

test('literal public mounts, hashes, navigation, no archives or protected fallback',async t=>{
 const mounts=createPublicMounts();assert.equal(publicPagePaths.length,15);assert.equal(mounts.size,21);
 const s=createCommissioningDashboard();await new Promise(r=>s.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>s.close(r)));const root='http://127.0.0.1:'+s.address().port+'/HobbyCorner';
 for(const [path,m] of mounts){
  const r=await fetch(root+path);assert.equal(r.status,200,path);assert.equal(r.headers.get('content-security-policy'),m.csp);assert.equal(r.headers.get('set-cookie'),null);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(await r.text(),m.body);
  const h=await fetch(root+path,{method:'HEAD'});assert.equal(h.status,200);assert.equal(await h.text(),'');assert.equal((await fetch(root+path+'?unexpected=1')).status,404);assert.equal((await fetch(root+path,{method:'POST'})).status,405);
  assert.match(m.csp,/connect-src [^;]+/);assert.doesNotMatch(m.csp,/unsafe-inline|unsafe-eval/);
 }
 const download=await(await fetch(root+'/downloads/')).text();assert.match(download,/No releases available/);assert.match(download,/disabled>Download selected release/);
 for(const path of ['/downloads/chrome-addon/release.zip','/downloads/manifest.json','/tools/rewards/assets/other.js','/tools/split-recall/assets/operational/unknown.js','/tools/product-manager/api/hc/v1/products/P','/private/session','/admin/employees/'])assert.equal((await fetch(root+path)).status,503,path);
 const dashboard=await(await fetch(root+'/')).text();for(const path of publicPagePaths)if(!['/employee/schedule/','/employee/pto/','/tools/preorders/','/tools/gw-preorders/','/tools/receiving/'].includes(path))assert.ok(dashboard.includes('href="/HobbyCorner'+path+'"'),path);
 console.log('PUBLIC_MOUNT_POLICY_JSON '+JSON.stringify([...mounts].map(([path,m])=>({path:'/HobbyCorner'+path,type:m.type,csp:m.csp,sha256:requireHash(m.body)}))));
});

test('Employee Home personal PIN is page-scoped and uses only exact inline script hashes',async t=>{
 const server=createCommissioningDashboard({basePath:'/HobbyCorner',pinRuntime:{handle:async()=>false,close:()=>{},employeePersonalPinEnabled:true}});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const origin='http://127.0.0.1:'+server.address().port;const response=await fetch(origin+'/HobbyCorner/employee/');const html=await response.text();
 assert.equal(response.status,200);assert.match(html,/Enter your Timeclock PIN/);assert.match(html,/up to 10 minutes/);assert.match(html,/hc-personal-lock/);assert.match(html,/keepalive:true/);assert.ok(html.includes('/HobbyCorner/private/employee/personal/unlock'));
 const csp=response.headers.get('content-security-policy');const scriptHashes=html.split('<script>').slice(1).map(x=>x.split('</script>')[0]).map(s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'");assert.equal(scriptHashes.length,2);for(const hash of scriptHashes)assert.ok(csp.includes(hash),hash);assert.match(csp,/connect-src 'self'/);assert.doesNotMatch(csp,/unsafe-inline|unsafe-eval/);
 const protectedResponse=await fetch(origin+'/HobbyCorner/private/employee/personal/session');assert.equal(protectedResponse.status,503);
});
