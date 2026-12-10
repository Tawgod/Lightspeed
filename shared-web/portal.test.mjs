import test from 'node:test';
import assert from 'node:assert/strict';
import {createPortalServer,portalConfig,routes} from './portal.mjs';
import http from 'node:http';
// Exact fixed shell script may appear once, never user/owner supplied markup.
const verifyShellScript=async response=>{const html=await response.text();const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];assert.equal(scripts.length,1);assert.ok(response.headers.get('content-security-policy').includes("'sha256-"+createHash('sha256').update(scripts[0][1]).digest('base64')+"'"));return {html,script:scripts[0][1],withoutScript:html.replace(scripts[0][0],'')};};

test('explicit fixture mode and origin/base validation',()=>{
 assert.throws(()=>portalConfig({publicOrigin:'https://example.invalid'}));
 for(const publicOrigin of ['http://example.invalid','https://user@example.invalid','https://example.invalid/path','https://example.invalid/?q=x','https://example.invalid/#x']) assert.throws(()=>portalConfig({publicOrigin,fixtureOnly:true}));
 for(const basePath of ['bad','/a/../b','/a//b','/a?x','/a%20b']) assert.throws(()=>portalConfig({publicOrigin:'https://example.invalid',fixtureOnly:true,basePath}));
 assert.equal(portalConfig({publicOrigin:'https://example.invalid',fixtureOnly:true,basePath:'/'}).basePath,'');
 assert.equal(new Set(routes.map(r=>r.id)).size,routes.length);
 assert.equal(new Set(routes.map(r=>r.path)).size,routes.length);
});
for(const [basePath,publicOrigin] of [['/HobbyCorner','https://timcorp-preview.invalid'],['','https://hobbycorner-preview.invalid']]){
 const label=basePath||'root';
 test(label+' native isolated HTTP contract',async t=>{
  const server=createPortalServer({basePath,publicOrigin,fixtureOnly:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const get=(p,opts={})=>fetch(origin+p,{redirect:'manual',...opts});
  await t.test('all registered previews and pending routes',async()=>{
   for(const r of routes){const response=await get(basePath+r.path);assert.equal(response.status,r.status==='fixture'?200:503,r.id);const body=await response.text();if(r.status==='fixture'){assert.match(body,/FICTIONAL DATA ONLY/);assert.match(body,/Signed out/);assert.ok(body.includes('href="'+basePath+'/portal-assets/portal.css"'));}else assert.match(body,/integration pending/);assert.equal(response.headers.get('set-cookie'),null);}
  });
  await t.test('portable stylesheet and links',async()=>{
   const response=await get(basePath+'/portal-assets/portal.css');assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/text\/css/);assert.match(await response.text(),/\.cards/);
   const home=await(await get(basePath+'/')).text();for(const r of routes.filter(r=>r.status==='fixture')) assert.ok(home.includes('href="'+basePath+r.path+'"'));assert.ok(home.includes(publicOrigin+basePath+'/'));
  });
  await t.test('canonical redirects preserve query and ignore forwarded origin',async()=>{
   for(const path of ['/store-operations?x=1','/timeclock?q=1']){const response=await get(basePath+path,{headers:{'X-Forwarded-Host':'bad.invalid','X-Forwarded-Proto':'http'}});assert.equal(response.status,308);assert.equal(response.headers.get('location'),basePath+(path.startsWith('/timeclock')?'/timeclock/?q=1':'/?x=1'));}
   if(basePath){assert.equal((await get(basePath+'?x=1')).headers.get('location'),basePath+'/?x=1');assert.equal((await get('/timeclock/')).status,404);assert.equal((await get('/hobbycorner/')).status,404);}
  });
  await t.test('no live API, auth or mutations; unknown paths fail closed',async()=>{
   for(const p of ['/login','/logout','/api/hc/v1/products']) assert.equal((await get(basePath+p,{headers:{Authorization:'Bearer fake','X-Role':'owner'}})).status,503);
   assert.equal((await get(basePath+'/timeclock/',{method:'POST',body:'fake'})).status,405);
   for(const p of ['/unknown/','/tools/unknown/','/timeclock/%2e%2e%2f','//timeclock/']) assert.equal((await get(basePath+p)).status,404,p);
   const result=await new Promise((resolve,reject)=>http.get(origin,{path:basePath+'/a/../timeclock/'},r=>{r.resume();resolve(r.statusCode)}).on('error',reject));assert.equal(result,404);
  });
  await t.test('sample filtering and safe output',async()=>{
   const filtered=await(await get(basePath+'/tools/product-manager/?q=000123')).text();assert.match(filtered,/000123/);assert.doesNotMatch(filtered,/000124/);
   const escaped=await verifyShellScript(await get(basePath+'/tools/product-manager/?q=%3Cscript%3E'));const clean=await verifyShellScript(await get(basePath+'/tools/product-manager/'));assert.equal(escaped.script,clean.script);assert.match(escaped.html,/&lt;script&gt;/);assert.doesNotMatch(escaped.withoutScript,/<script>/);
   const response=await get(basePath+'/');assert.equal(response.headers.get('cache-control'),'no-store');assert.match(response.headers.get('content-security-policy'),/default-src 'none'/);
  });
 });
}

const descriptor={routeId:'products',owner:'Product Manager',sourceRevision:'a'.repeat(40),mode:'fictional-only',columns:['Name','SKU'],rows:[['<script>','000099']],controls:['Example edit'],hint:'Owner sample only'};
test('fixture mount validation rejects foreign routes, owners, live mode and unknown fields',()=>{
 const config={publicOrigin:'https://example.invalid',fixtureOnly:true};
 for(const invalid of [{...descriptor,owner:'Count'},{...descriptor,routeId:'downloads'},{...descriptor,mode:'live'},{...descriptor,sourceRevision:'latest'},{...descriptor,rows:[['bad']]},{...descriptor,html:'<script>'}]) assert.throws(()=>createPortalServer({...config,fixtureMounts:[invalid]}));
 assert.throws(()=>createPortalServer({...config,fixtureMounts:[descriptor,descriptor]}));
});
for(const basePath of ['/HobbyCorner','']){
 test((basePath||'root')+' mounted fixture and blocked download',async t=>{
  const source=structuredClone(descriptor);
  const server=createPortalServer({publicOrigin:'https://example.invalid',basePath,fixtureOnly:true,fixtureMounts:[source]});
  source.rows[0][1]='changed after mount';
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=(path,options)=>fetch('http://127.0.0.1:'+server.address().port+basePath+path,options);
  const {html:product,script:productScript,withoutScript}=await verifyShellScript(await get('/tools/product-manager/'));const home=await verifyShellScript(await get('/'));assert.equal(productScript,home.script);
  assert.match(product,/000099/);assert.match(product,/&lt;script&gt;/);assert.doesNotMatch(withoutScript,/<script>|changed after mount|Demo paint/);
  const response=await get('/downloads/');assert.equal(response.status,200);
  const html=await response.text();assert.match(html,/Download Chrome Addon/);assert.match(html,/<button disabled>Download Chrome Addon/);assert.match(html,/No approved installation package/);
  for(const method of ['GET','HEAD','POST']){
   const denied=await get('/downloads/chrome-addon/example.zip',{method,headers:{Authorization:'Bearer fake','X-Role':'owner'}});
   assert.equal(denied.status,method==='POST'?405:503);assert.equal(denied.headers.get('content-disposition'),null);assert.equal(denied.headers.get('cache-control'),'no-store');
  }
  assert.equal((await get('/portal-assets/example.zip')).status,404);
 });
}

import {createHash} from 'node:crypto';
import {validateDownloadHistory} from './interactive-mount.mjs';
const script='document.getElementById("demo").onclick=()=>document.getElementById("result").textContent="Fictional selected";';
const html='<!doctype html><html><body><h1>Offline fictional example</h1><button id="demo">Select example</button><p id="result"></p><script>'+script+'</script></body></html>';
const interactive={routeId:'products',owner:'Product Manager',sourceRevision:'a'.repeat(40),mode:'fictional-only',html,sha256:createHash('sha256').update(html).digest('hex'),scriptHashes:[createHash('sha256').update(script).digest('base64')]};
const release={mode:'fictional-only',releaseId:'example-1',version:'0.0.3',sourceRevision:'b'.repeat(40),sha256:'c'.repeat(64),sizeBytes:123,compatibility:'Example only',instructions:'<script>not an instruction</script>'};
test('reviewed interactive bundle and metadata are bounded, exact and non-authorizing',()=>{
 const config={publicOrigin:'https://example.invalid',fixtureOnly:true};
 for(const bad of [{...interactive,sha256:'0'.repeat(64)},{...interactive,html:html+'x'},{...interactive,routeId:'downloads'},{...interactive,owner:'Count'},{...interactive,mode:'live'},{...interactive,scriptHashes:['invalid']},{...interactive,allowSameOrigin:true}])assert.throws(()=>createPortalServer({...config,interactiveMounts:[bad]}));
 assert.throws(()=>createPortalServer({...config,interactiveMounts:[interactive,interactive]}));
 for(const bad of [{...release,mode:'approved'},{...release,downloadUrl:'https://example.invalid'},{...release,sha256:'bad'},{...release,sizeBytes:0},{...release,releaseId:'../example'}])assert.throws(()=>createPortalServer({...config,downloadPreview:bad}));
});
for(const basePath of ['/HobbyCorner','']){
 test((basePath||'root')+' interactive fixture assets and fictional release metadata',async t=>{
  const server=createPortalServer({publicOrigin:'https://example.invalid',basePath,fixtureOnly:true,interactiveMounts:[interactive],downloadPreview:release});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=(path,options)=>fetch('http://127.0.0.1:'+server.address().port+basePath+path,options);
  const page=await(await get('/tools/product-manager/')).text();
  assert.ok(page.includes('sandbox="allow-scripts" src="'+basePath+'/portal-assets/products/frame.html"'));
  assert.doesNotMatch(page,/allow-same-origin|Offline fictional example/);
  const frame=await get('/portal-assets/products/frame.html');assert.equal(await frame.text(),html);
  const csp=frame.headers.get('content-security-policy');assert.match(csp,/sandbox allow-scripts/);assert.match(csp,/connect-src 'none'/);assert.match(csp,/form-action 'none'/);assert.ok(csp.includes(interactive.scriptHashes[0]));assert.doesNotMatch(csp,/allow-same-origin|unsafe-eval/);
  assert.equal((await get('/portal-assets/inventory/frame.html')).status,404);
  assert.equal((await get('/portal-assets/products/other.js')).status,404);
  assert.equal((await get('/portal-assets/products/frame.html',{method:'POST'})).status,405);
  const downloads=await(await get('/downloads/')).text();assert.match(downloads,/Employee PIN sign-in required/);assert.doesNotMatch(downloads,/0\.0\.3|example-1|not an instruction/);assert.match(downloads,/<button disabled>Download Chrome Addon/);
  assert.equal((await get('/downloads/chrome-addon/example-1')).status,503);
  const forged=await get('/downloads/',{headers:{Authorization:'Bearer fake','X-Role':'owner',Cookie:'session=fake'}});assert.doesNotMatch(await forged.text(),/example-1|0\.0\.3/);assert.equal(forged.headers.get('cache-control'),'no-store');
 });
}

test('three version retention model sorts numerically, generates versioned filenames and rejects ambiguous records',()=>{
 const older={...release,releaseId:'example-2',version:'0.0.2',sha256:'d'.repeat(64)};
 const oldest={...release,releaseId:'example-10',version:'0.0.10',sha256:'e'.repeat(64)};
 const rows=validateDownloadHistory([release,older,oldest]);
 assert.deepEqual(rows.map(x=>x.filename),['Hobby-Corner-Chrome-Addon-v0.0.10.zip','Hobby-Corner-Chrome-Addon-v0.0.3.zip','Hobby-Corner-Chrome-Addon-v0.0.2.zip']);
 assert.deepEqual(rows.map(x=>x.slot),['latest','previous','previous']);
 assert.ok(Object.isFrozen(rows)&&Object.isFrozen(rows[0]));
 for(const entries of [[release,release],[release,{...older,version:'0.0.3.0'}],[release,{...older,sha256:release.sha256}],[{...release,version:'../1'}],[{...release,version:'0.0.65536'}],[release,older,oldest,release]])assert.throws(()=>validateDownloadHistory(entries));
});

import {createPreviewServer,reviewedTimeclockMounts,timeclockSourceRevision} from './preview-entry.mjs';
test('owner Timeclock fixture composition pins both exact artifacts and rejects live mode',()=>{
 const mounts=reviewedTimeclockMounts();assert.deepEqual(mounts.map(x=>x.routeId),['timeclock','attendance']);assert.ok(mounts.every(x=>x.sourceRevision===timeclockSourceRevision));
 assert.throws(()=>createPreviewServer({fixtureOnly:false}));
});
for(const basePath of ['/HobbyCorner','']){
 test('Timeclock owner artifacts mount on '+(basePath||'/'),async t=>{
  const server=createPreviewServer({publicOrigin:'https://example.invalid',basePath,fixtureOnly:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=path=>fetch('http://127.0.0.1:'+server.address().port+basePath+path);
  for(const m of reviewedTimeclockMounts()){
   const route=m.routeId==='timeclock'?'/timeclock/':'/admin/timeclock/';
   const page=await get(route);assert.equal(page.status,200);assert.match(await page.text(),/sandbox="allow-scripts"/);
   const artifact=await get('/portal-assets/'+m.routeId+'/frame.html');assert.equal(artifact.status,200);assert.equal(createHash('sha256').update(await artifact.text()).digest('hex'),m.sha256);assert.match(artifact.headers.get('content-security-policy'),/sandbox allow-scripts/);
  }
  assert.match(await(await get('/downloads/')).text(),/Employee PIN sign-in required/);
 });
}

for(const basePath of ['/HobbyCorner','']){
 test('separate store and employee dashboards '+(basePath||'/'),async t=>{
  const server=createPortalServer({publicOrigin:'https://example.invalid',basePath,fixtureOnly:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=path=>fetch('http://127.0.0.1:'+server.address().port+basePath+path);
  const home=await(await get('/')).text(),employee=await(await get('/employee/')).text();
  assert.match(home,/<h1>Store Operations Dashboard<\/h1>/);assert.match(home,/Quick Actions/);assert.match(home,/Priority Review/);assert.match(home,/Example metrics below are fictional/);
  assert.match(employee,/<h1>Employee Home<\/h1>/);assert.match(employee,/My Timeclock/);assert.match(employee,/My Schedule/);assert.match(employee,/My PTO/);assert.match(employee,/My Pay History/);
  const personal=employee.split('<main>')[1];assert.doesNotMatch(personal,/Open Special Orders|Quick Actions|Priority Review|Download Chrome Addon|Product Manager/);
  assert.ok(home.includes('href="'+basePath+'/employee/"'));assert.ok(employee.includes('href="'+basePath+'/timeclock/"'));
  for(const path of ['/employee/schedule/','/employee/pto/','/employee/pay-history/'])assert.equal((await get(path)).status,503);
  assert.match(await(await get('/downloads/')).text(),/Employee PIN sign-in required/);
 });
}

import {dashboardPresentation} from './dashboard-presentation.mjs';
test('fictional dashboard distinguishes observed zero, missing and stale; no arbitrary real source',()=>{
 const source={open:{status:'example',count:0},'needs-ordering':{status:'stale',count:6}};
 const rows=dashboardPresentation(source);source.open.count=8;
 assert.equal(rows[0].value,'0');assert.equal(rows[1].status,'stale');assert.equal(rows[2].value,'—');assert.equal(rows[2].status,'unavailable');assert.ok(Object.isFrozen(rows)&&Object.isFrozen(rows[0]));
 for(const bad of [{open:{status:'current',count:2}},{open:{status:'unavailable',count:0}},{open:{status:'example',count:-1}},{open:{status:'example',count:2,customer:'name'}},{other:{status:'example',count:1}}])assert.throws(()=>dashboardPresentation(bad));
});
for(const basePath of ['/HobbyCorner','']){
 test('dashboard uses one fictional projection for cards and glance '+(basePath||'/'),async t=>{
  const server=createPortalServer({publicOrigin:'https://example.invalid',basePath,fixtureOnly:true,dashboardFixture:{open:{status:'example',count:0},'needs-ordering':{status:'stale',count:6}}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const html=await(await fetch('http://127.0.0.1:'+server.address().port+basePath+'/')).text();
  assert.match(html,/data-state="example"><h3>Open Special Orders<\/h3><strong>0<\/strong>/);
  assert.match(html,/data-state="unavailable"><h3>On the Way<\/h3><strong>—<\/strong>/);
  assert.equal((html.match(/Stale fictional observation — not current/g)||[]).length,2);
  assert.match(html,/Example metrics below are fictional/);
 });
}

for(const basePath of ['/HobbyCorner','']){
 test('route directory and summary slots, reviewed pending owner mount auto-enables navigation '+(basePath||'/'),async t=>{
  const order={...interactive,routeId:'orders',owner:'Unified Orders'};
  const server=createPortalServer({publicOrigin:'https://example.invalid',basePath,fixtureOnly:true,interactiveMounts:[order],dashboardFixture:{open:{status:'example',count:0}}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=(path,options)=>fetch('http://127.0.0.1:'+server.address().port+basePath+path,options);
  const res=await get('/portal-api/v1/routes');assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
  const d=await res.json();const o=d.routes.find(x=>x.id==='orders');assert.equal(o.state,'interactive-preview');assert.equal(o.navigable,true);assert.equal(o.previewUrl,'https://example.invalid'+basePath+'/tools/special-orders/');assert.equal(o.intendedProductionUrl,'https://timcorp-projects.com/HobbyCorner/tools/special-orders/');assert.equal(o.productionActivated,false);
  assert.equal(d.routes.find(x=>x.id==='preorders').navigable,false);const home=await(await get('/')).text();assert.match(home,new RegExp('href="'+basePath+'/tools/special-orders/"'));assert.match(home,new RegExp('class="quick"><a href="'+basePath+'/tools/special-orders/">Special Orders</a>'));
  assert.equal((await get('/tools/special-orders/')).status,200);assert.equal((await get('/portal-assets/orders/frame.html')).status,200);assert.equal((await get('/tools/preorders/')).status,503);
  const sum=await get('/portal-api/v1/dashboard/summary/special-orders');assert.equal(sum.status,200);const s=await sum.json();assert.equal(s.mode,'fictional-only');assert.equal(s.metrics.find(x=>x.id==='open').count,0);assert.equal(s.metrics.find(x=>x.id==='held').count,null);
  assert.equal((await get('/portal-api/v1/dashboard/summary/preorders')).status,503);assert.equal((await get('/portal-api/v1/dashboard/summary/unknown')).status,404);assert.equal((await get('/portal-api/v1/dashboard/summary/special-orders',{method:'POST'})).status,405);
 });
}

for(const basePath of ['/HobbyCorner','']){
 test('Admin Settings accepts only reviewed fictional Admin mount; no configuration or delivery endpoint '+(basePath||'/'),async t=>{
  const settings={...interactive,routeId:'settings',owner:'Admin'};
  const opts={publicOrigin:'https://example.invalid',basePath,fixtureOnly:true};
  for(const bad of [{...settings,owner:'Unified Orders'},{...settings,mode:'live'},{...settings,sha256:'0'.repeat(64)},{...settings,settingsDatabase:'other'}])assert.throws(()=>createPortalServer({...opts,interactiveMounts:[bad]}));
  const server=createPortalServer({...opts,interactiveMounts:[settings]});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=(path,options)=>fetch('http://127.0.0.1:'+server.address().port+basePath+path,options);
  const directory=await(await get('/portal-api/v1/routes')).json();const row=directory.routes.find(r=>r.id==='settings');
  assert.equal(row.state,'interactive-preview');assert.equal(row.owner,'Admin');assert.equal(row.navigable,true);assert.equal(row.productionActivated,false);
  const page=await get('/admin/settings/');assert.equal(page.status,200);assert.match(await page.text(),/sandbox="allow-scripts"/);
  const frame=await get('/portal-assets/settings/frame.html');assert.equal(frame.status,200);assert.match(frame.headers.get('content-security-policy'),/connect-src 'none'/);assert.match(frame.headers.get('content-security-policy'),/form-action 'none'/);
  assert.equal((await get('/admin/settings/',{method:'POST'})).status,405);
  assert.equal((await get('/portal-api/v1/settings')).status,404);
  assert.equal((await get('/portal-api/v1/settings/test-send',{method:'POST'})).status,405);
 });
}

for(const basePath of ['/HobbyCorner',''])test('navigation preference is hash-pinned shell-only '+basePath,async t=>{const server=createPortalServer({publicOrigin:'https://example.invalid',basePath,fixtureOnly:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));const response=await fetch('http://127.0.0.1:'+server.address().port+basePath+'/');const html=await response.text();assert.match(html,/id="nav-toggle"[^>]*aria-controls="portal-navigation" aria-expanded="true" hidden/);const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];assert.equal(scripts.length,1);assert.ok(response.headers.get('content-security-policy').includes("'sha256-"+createHash('sha256').update(scripts[0][1]).digest('base64')+"'"));assert.doesNotMatch(response.headers.get('content-security-policy'),/unsafe-inline|unsafe-eval|script-src 'self'/);assert.equal(response.headers.get('set-cookie'),null);});
