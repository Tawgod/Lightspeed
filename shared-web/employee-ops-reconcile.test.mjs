import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createPublicMounts} from './public-mounts.mjs';
import {createCommissioningDashboard} from './commissioning-dashboard.mjs';
const mounts=createPublicMounts();
const actual=[...mounts].map(([path,m])=>({path:'/HobbyCorner'+path,type:m.type,csp:m.csp,sha256:createHash('sha256').update(m.body).digest('hex')}));
test('preserve existing tool mounts including Czar Product Manager; only Settings plus new data-free mounts',()=>{
 const pinned=JSON.parse(readFileSync(new URL('./public-mount-policy.json',import.meta.url)));
 assert.equal(mounts.size,22);
 for(const row of pinned){if(/\/(?:admin\/settings|tools\/special-orders)\/$/.test(row.path))continue;assert.deepEqual(actual.find(x=>x.path===row.path),row,row.path)}
 assert.equal(actual.find(x=>x.path.endsWith('/tools/product-manager/')).sha256,'d207cbfe07a65ddb37e303debf639a5f64e608a11f5bd6c768124bc17ac59ce2');
 for(const path of ['/employee/schedule/','/employee/pto/','/admin/payroll/']){
  const m=mounts.get(path);assert.ok(m);
  assert.doesNotMatch(m.body,/data-hc-tool-session=|hc:tool-session-ready/);
  assert.doesNotMatch(m.csp,/\/api\/hc\/v1\//);
  assert.match(m.body,/connection|locked/i);
 }
 const admin=mounts.get('/admin/settings/');assert.match(admin.body,/Owner password/);assert.match(admin.body,/admin\/payroll/);
 assert.match(admin.csp,/private\/security\/owner\/login/);
 assert.doesNotMatch(admin.body,/id="review-days"|special-order\.ready|gw-preorder\.announcement/);
 assert.match(admin.body,/Timeclock administration/);assert.match(admin.body,/timeclock\.open-shift/);
 const orders=mounts.get('/tools/special-orders/settings/');assert.ok(orders);assert.match(orders.body,/id="review-days"/);assert.match(orders.body,/special-order\.ready/);assert.doesNotMatch(orders.body,/timeclock\.open-shift|id="security-admin-live"|id="global-channelId"/);assert.doesNotMatch(orders.csp,/private\/security\/|\/api\/hc\/v1\//);
 assert.match(mounts.get('/tools/special-orders/').body,/href="\/HobbyCorner\/tools\/special-orders\/settings\/"/);
 console.log('RECONCILED_MOUNT_MANIFEST '+JSON.stringify(actual));
});
test('same PIN entry on Employee Home; no ordinary tool session unlock; denied personal and admin routes',async t=>{
 const server=createCommissioningDashboard({gatewaySession:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port+'/HobbyCorner';
 const response=await fetch(base+'/employee/');const body=await response.text();assert.match(body,/same four-digit Timeclock PIN/);assert.match(body,/id="hc-personal-pin"/);assert.match(body,/pattern="\[0-9\]\{4\}"/);assert.match(body,/private\/employee\/personal\//);assert.doesNotMatch(body,/hc:tool-session-ready/);
 console.log('EMPLOYEE_HOME_PIN_POLICY '+JSON.stringify({path:'/HobbyCorner/employee/',type:'text/html',csp:response.headers.get('content-security-policy'),sha256:createHash('sha256').update(body).digest('hex')}));
 for(const path of ['/private/employee/personal/unlock','/private/employee/personal/session','/private/employee/personal/logout','/employee/schedule/api/hc/v1/self','/employee/pto/api/hc/v1/self','/admin/payroll/api/hc/v1/report','/private/security/owner/session'])assert.equal((await fetch(base+path)).status,503,path);
 for(const m of body.matchAll(/<script>([\s\S]*?)<\/script>/g))assert.ok(response.headers.get('content-security-policy').includes("'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'"));
});
