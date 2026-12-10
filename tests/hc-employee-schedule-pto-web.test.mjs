import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
import {createCommissioningDashboard} from '../shared-web/commissioning-dashboard.mjs';
import {chromium} from 'playwright';
const origin='https://timcorp-projects.com',base='/HobbyCorner',mounts=createPublicMounts();
test('data-free exact mount, scoped CSP and navigation',()=>{
 for(const kind of ['schedule','pto']){
  const path='/employee/'+kind+'/',m=mounts.get(path);assert.equal(m.type,'text/html');assert.match(m.body,new RegExp('data-hc-tool-session="'+kind+'"'));const nav=m.body.match(/<nav class="hc-global-sidebar"[\s\S]*?<\/nav>/)?.[0];assert.ok(nav);assert.match(nav,/href="\/HobbyCorner\/employee\/" aria-current="page"/);assert.doesNotMatch(nav,/employee\/(?:schedule|pto|pay-history)/);assert.ok(m.csp.includes(origin+base+path+'api/hc/v1/'));assert.match(m.csp,/frame-ancestors 'none'/);assert.doesNotMatch(m.body,/secret role|other private|pin_hash|x-timeclock-admin-secret/);
  for(const x of m.body.matchAll(/<(script|style)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi))if(x[2])assert.ok(m.csp.includes("'sha256-"+createHash('sha256').update(x[2]).digest('base64')+"'"));
 }
});
test('native HTTP and desktop/mobile Chromium privacy and shared session',async t=>{
 const server=createCommissioningDashboard({gatewaySession:true});await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));const local='http://127.0.0.1:'+server.address().port;let browser;
 try{
  const home=await(await fetch(local+base+'/employee/')).text();for(const kind of ['schedule','pto']){const path=base+'/employee/'+kind+'/';assert.doesNotMatch(home,new RegExp('href="'+path.replaceAll('/','\\/')+'"'));assert.equal((await fetch(local+path)).status,200);assert.equal((await fetch(local+path.slice(0,-1),{redirect:'manual'})).status,308);assert.equal((await fetch(local+path+'api/hc/v1/self')).status,503)}
  browser=await chromium.launch({headless:true});
  for(const viewport of [{width:1280,height:800},{width:390,height:844}])await t.test('Chromium '+viewport.width,async()=>{
   const c=await browser.newContext({viewport});const p=await c.newPage();let signed=false,allowed=true,reads=0,errors=[];p.on('pageerror',e=>errors.push(String(e)));
   const auth=()=>({status:'AUTHENTICATED',session:{employeeId:'42',tools:allowed?['schedule','pto']:['products'],idleUntil:Date.now()+900000,expiresAt:Date.now()+1800000}});
   await c.route(origin+'/**',async route=>{
    const u=new URL(route.request().url());
    if(u.pathname===base+'/private/session')return route.fulfill({status:signed?200:401,contentType:'application/json',body:JSON.stringify(signed?auth():{})});
    if(u.pathname===base+'/private/session/login'){assert.deepEqual(route.request().postDataJSON(),{pin:'0123'});signed=true;return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(auth())})}
    if(u.pathname===base+'/private/session/logout'){signed=false;return route.fulfill({status:200,contentType:'application/json',body:'{}'})}
    if(u.pathname.endsWith('/api/hc/v1/self')){
     assert.ok(signed&&allowed);assert.equal(route.request().method(),'GET');assert.deepEqual([...u.searchParams.keys()],['from','to']);reads++;
     const from=u.searchParams.get('from'),to=u.searchParams.get('to'),kind=u.pathname.includes('/schedule/')?'schedule':'pto';
     return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({schema:'hc.timeclock.employee-'+kind+'/1',from,to,...(kind==='schedule'?{shifts:[{id:'1',date:from,start:'09:00:00',end:'17:30:00',status:'SCHEDULED'},{id:'2',date:from,start:'18:00:00',end:'19:00:00',status:'OPEN'}],storeHours:[]}:{ptoEligible:true,balance:{status:'external-authority',availableMinutes:null},requests:[{id:'1',startDate:from,endDate:from,usePto:true,requestedHours:'2.25',status:'APPROVED',reason:'Fixture <text>',managerNote:'Approved'}]})})});
    }
    const r=await fetch(local+u.pathname+u.search,{method:route.request().method(),redirect:'manual'});return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()});
   });
   try{
    await p.goto(origin+base+'/employee/schedule/');await p.locator('#employee-pin-form').waitFor({state:'visible'});assert.equal(reads,0);assert.equal(await p.locator('#ew-load').isDisabled(),true);
    await p.locator('#employee-pin').fill('0123');await p.locator('#employee-pin-form button').click();await p.locator('#ew-results').waitFor({state:'visible'});assert.match(await p.locator('#ew-results').textContent(),/My scheduled shift.*9:00 AM.*5:30 PM.*Open shift/s);assert.equal(reads,1);
    await p.locator('#ew-next').click();await p.locator('#ew-results').waitFor({state:'visible'});assert.equal(reads,2);
    await p.goto(origin+base+'/employee/pto/');await p.locator('#ew-results').waitFor({state:'visible'});assert.match(await p.locator('#ew-results').textContent(),/APPROVED.*Fixture <text>/s);assert.match(await p.locator('#ew-details').textContent(),/balance: not connected/);assert.equal(reads,3);
    await p.locator('#employee-signout').click();await p.locator('#ew-results').waitFor({state:'hidden'});assert.equal(await p.locator('#ew-results').textContent(),'');assert.equal(await p.locator('#ew-details').textContent(),'');
    allowed=false;await p.locator('#employee-pin-form').waitFor({state:'visible'});await p.locator('#employee-pin').fill('0123');await p.locator('#employee-pin-form button').click();await p.locator('[data-hc-tool-session] [role=status]').filter({hasText:'Tool access is not assigned'}).waitFor({state:'visible'});assert.equal(await p.locator('#ew-load').isDisabled(),true);assert.equal(reads,3);
    assert.deepEqual(errors,[]);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   }finally{await c.close()}
  });
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
});
