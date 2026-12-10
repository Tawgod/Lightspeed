import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
import {createCommissioningDashboard} from '../shared-web/commissioning-dashboard.mjs';
import {chromium} from 'playwright';
const base='/HobbyCorner',path='/admin/payroll/',origin='https://timcorp-projects.com';
const mounts=createPublicMounts();
const mount=mounts.get(path);
test('exact native payroll page is framed, pinned and uses only canonical session and payroll scope',()=>{
 assert.equal(mount.type,'text/html');assert.match(mount.body,/id="hc-payroll"/);assert.match(mount.body,/data-hc-tool-session="payroll"/);
 assert.match(mount.body,/href="\/HobbyCorner\/admin\/payroll\/" aria-current="page"/);
 assert.match(mount.csp,/https:\/\/timcorp-projects\.com\/HobbyCorner\/admin\/payroll\/api\/hc\/v1\//);
 assert.match(mount.csp,/frame-ancestors 'none'/);assert.match(mount.csp,/form-action 'none'/);
 assert.doesNotMatch(mount.body,/Fixture Active|Fixture Former|x-timeclock-admin-secret|pin_hash/);
 for(const m of mount.body.matchAll(/<(script|style)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)){
  if(m[2])assert.ok(mount.csp.includes("'sha256-"+createHash('sha256').update(m[2]).digest('base64')+"'"));
 }
 assert.equal(mounts.size,21);
});
test('native HTTP mount, denial and actual Chromium desktop/mobile shared session behavior',async t=>{
 const server=createCommissioningDashboard({gatewaySession:true});
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const local='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  const page=await fetch(local+base+path);assert.equal(page.status,200);assert.equal(await page.text(),mount.body);
  const head=await fetch(local+base+path,{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
  assert.equal((await fetch(local+base+path.slice(0,-1),{redirect:'manual'})).status,308);
  assert.equal((await fetch(local+base+path+'api/hc/v1/report')).status,503);
  const dashboard=await (await fetch(local+base+'/')).text();assert.match(dashboard,/Open Payroll/);
  browser=await chromium.launch({headless:true});
  for(const viewport of [{width:1280,height:800},{width:390,height:844}])await t.test('browser '+viewport.width,async()=>{
   const context=await browser.newContext({viewport});const p=await context.newPage();let signedIn=false,allowed=true,requests=0,errors=[];
   p.on('pageerror',e=>errors.push(String(e)));
   const body=()=>({status:'AUTHENTICATED',session:{employeeId:'42',tools:allowed?['payroll']:['products'],idleUntil:Date.now()+900000,expiresAt:Date.now()+1800000}});
   await context.route(origin+'/**',async route=>{
    const u=new URL(route.request().url());
    if(u.pathname===base+'/private/session'){
     return route.fulfill({status:signedIn?200:401,contentType:'application/json',body:JSON.stringify(signedIn?body():{})});
    }
    if(u.pathname===base+'/private/session/login'){assert.deepEqual(route.request().postDataJSON(),{pin:'0123'});signedIn=true;return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body())});}
    if(u.pathname===base+'/private/session/logout'){signedIn=false;return route.fulfill({status:200,contentType:'application/json',body:'{}'})}
    if(u.pathname===base+path+'api/hc/v1/report'){
     requests++;assert.ok(signedIn&&allowed);
     const startDate=u.searchParams.get('startDate'),endDate=u.searchParams.get('endDate');
     const worked={workedMicros:'172800000000',regularMicros:'144000000000',overtimeMicros:'28800000000',workedMinutes:2880,regularMinutes:2400,overtimeMinutes:480};
     const r={schema:'hc.timeclock.payroll-report/1',roundingPolicy:'weekly-cumulative-nearest-minute-v1',status:'review',startDate,endDate,coverageStart:'2026-12-27',coverageEnd:'2027-01-16',sourceRevision:'fixture-only',period:null,observedTotals:worked,employees:[{employeeId:'1',name:'Fixture <not html>',active:true,worked,days:[],weeks:[{startDate:'2027-01-03',endDate:'2027-01-09',elapsed:true,workedMinutes:2880,regularMinutes:2400,overtimeMinutes:480}],entries:[],pto:[]}],issues:[{employeeId:'1',code:'PTO_PENDING'}],preview:null};
     return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(r)});
    }
    const response=await fetch(local+u.pathname+u.search,{method:route.request().method(),redirect:'manual'});return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
   });
   try{
    await p.goto(origin+base+path);await p.locator('#employee-pin-form').waitFor({state:'visible'});
    assert.equal(await p.locator('#pr-load').isDisabled(),true);assert.equal(requests,0);
    await p.locator('#employee-pin').fill('0123');await p.locator('#employee-pin-form button').click();await waitForState(p,'#pr-load',async el=>!(await el.isDisabled()));
    await p.locator('#pr-month').fill('2027-01');await p.locator('#pr-half').selectOption('first');await p.locator('#pr-load').click();
    await waitForState(p,'#pr-summary-rows',async el=>(await el.textContent()).includes('Fixture <not html>'));
    assert.equal(await p.locator('#pr-worked').textContent(),'48:00');assert.equal(await p.locator('#pr-ot').textContent(),'8:00');assert.equal(requests,1);
    await p.locator('[data-pr-tab="weekly"]').click();assert.match(await p.locator('#pr-weekly-rows').textContent(),/2027-01-032027-01-0948:0040:008:00/);
    await p.locator('[data-pr-tab="issues"]').click();assert.match(await p.locator('#pr-issues-rows').textContent(),/PTO approval pending/i);
    await p.locator('[data-pr-tab="export"]').click();assert.equal(await p.locator('#pr-export-button').isDisabled(),true);assert.equal(await p.locator('#pr-finalize').isDisabled(),true);
    await p.locator('#employee-signout').click();await waitForState(p,'#pr-load',async el=>await el.isDisabled());
    assert.equal(await p.locator('#pr-summary-rows').textContent(),'');assert.equal(await p.locator('#pr-worked').textContent(),'—');
    allowed=false;await p.locator('#employee-pin-form').waitFor({state:'visible'});await p.locator('#employee-pin').fill('0123');await p.locator('#employee-pin-form button').click();await waitForState(p,'#employee-pin-message',async el=>(await el.textContent())==='Signed in.');
    assert.equal(await p.locator('#pr-load').isDisabled(),true);assert.equal(requests,1);assert.deepEqual(errors,[]);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   }finally{await context.close()}
  });
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
});

async function waitForState(page,selector,predicate,timeout=5000){
 const end=Date.now()+timeout,locator=page.locator(selector);
 while(Date.now()<end){if(await predicate(locator))return;await new Promise(resolve=>setTimeout(resolve,25));}
 throw new Error(`Timed out waiting for ${selector} state`);
}
