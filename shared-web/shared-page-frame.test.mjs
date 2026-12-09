import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {createCommissioningDashboard} from './commissioning-dashboard.mjs';import {createPublicMounts,publicPagePaths} from './public-mounts.mjs';import {mountedFramePaths,sharedFrameStyle,sharedFrameScript,sharedHeaderScript,frameHash} from './shared-page-frame.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
test('all mounted pages have one identical global sidebar, one header, one PIN location, and exact CSP',async t=>{
 const server=createCommissioningDashboard({pinRuntime:{handle:async()=>false,close:()=>{}}});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port+'/HobbyCorner',mounts=createPublicMounts();assert.equal(mounts.size,18);assert.deepEqual([...mountedFramePaths].sort(),['/','/employee/',...publicPagePaths].sort());
 let hrefs=null;
 const rows=[];
 for(const path of mountedFramePaths){
  const r=await fetch(base+path);assert.equal(r.status,200,path);const html=await r.text(),csp=r.headers.get('content-security-policy');
  assert.equal((html.match(/data-hc-shared-ui="2"/g)||[]).length,1,path);assert.equal((html.match(/id="hc-shared-sidebar"/g)||[]).length,1,path);
  const nav=html.match(/<nav class="hc-global-sidebar"[\s\S]*?<\/nav>/)?.[0];assert.ok(nav,path);
  const links=[...nav.matchAll(/href="([^"]+)"/g)].map(m=>m[1]);assert.equal(links.length,14,path);if(hrefs===null)hrefs=links;assert.deepEqual(links,hrefs,path);assert.equal((nav.match(/aria-current="page"/g)||[]).length,1,path);assert.ok(nav.includes('href="/HobbyCorner'+path+'" aria-current="page"'));
  const header=html.match(/<header class="hc-global-header"[\s\S]*?<\/header>/)?.[0];assert.ok(header.includes('id="employee-pin-form"'),path);assert.ok(header.includes('id="employee-signout"'),path);assert.equal((html.match(/id="employee-pin-form"/g)||[]).length,1,path);
  assert.equal(r.headers.get('set-cookie'),null);assert.doesNotMatch(csp,/unsafe-inline|unsafe-eval/);
  for(const tag of ['script','style'])for(const m of html.matchAll(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','gi'))){if(m[1]&&!/^<script\b[^>]*\bsrc=/i.test(m[0]))assert.ok(csp.includes(frameHash(m[1])),path+' '+tag)}
  if(path==='/tools/product-manager/'||path==='/tools/product-scanner/'||path==='/tools/inventory-counting/')assert.match(html,/data-hc-alpha-catalog/);
  if(path==='/admin/settings/')assert.match(html,/Employee sign-in does not grant Owner access/);
  if(path==='/tools/labels/')assert.match(html,/PIN is optional/);
  if(path==='/downloads/')assert.match(html,/No releases available/);
  if(path==='/'||path==='/employee/')rows.push({path:'/HobbyCorner'+path,csp});
 }
 for(const p of ['/private/session','/admin/employees/','/downloads/chrome-addon/release.zip','/api/hc/v1/products/P'])assert.equal((await fetch(base+p)).status,503,p);
 const manifest=[...mounts].map(([path,m])=>({path:'/HobbyCorner'+path,type:m.type,csp:m.csp,sha256:sha(m.body)}));console.log('FRAME_MOUNT_MANIFEST '+JSON.stringify(manifest));
 console.log('FRAME_DOWNLOADS_FIXTURE '+Buffer.from(mounts.get('/downloads/').body).toString('base64'));
 const off=createCommissioningDashboard();await new Promise(r=>off.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>off.close(r)));const response=await fetch('http://127.0.0.1:'+off.address().port+'/HobbyCorner/');assert.doesNotMatch(await response.text(),/id="employee-pin-form"/);assert.ok(response.headers.get('content-security-policy').includes(frameHash(sharedFrameScript)));
 console.log('FRAME_DASHBOARD_POLICY '+JSON.stringify({enabled:rows[0].csp,disabled:response.headers.get('content-security-policy')}));
});
