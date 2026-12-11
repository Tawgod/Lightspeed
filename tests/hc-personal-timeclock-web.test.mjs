import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCommissioningDashboard} from '../shared-web/commissioning-dashboard.mjs';
import {chromium} from 'playwright';
test('Employee Home exact protected route and native browser routine workflow',async()=>{
 const server=createCommissioningDashboard({gatewaySession:true});
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const local='http://127.0.0.1:'+server.address().port,origin='https://timcorp-projects.com',home='/HobbyCorner/employee/',base='/HobbyCorner/private/employee/personal/';
 let browser;
 try{
  const response=await fetch(local+home),html=await response.text(),csp=response.headers.get('content-security-policy');
  assert.equal(response.status,200);assert.ok(csp.includes(origin+base+'operation'));assert.match(html,/id="hc-tc-in"/);
  for(const x of html.matchAll(/<(script|style)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi))if(x[2])assert.ok(csp.includes("'sha256-"+createHash('sha256').update(x[2]).digest('base64')+"'"));
  console.log('PERSONAL_HOME_MOUNT '+JSON.stringify({path:home,type:'text/html',csp,sha256:createHash('sha256').update(html).digest('hex')}));
  assert.equal((await fetch(local+base+'operation',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,405);
  browser=await chromium.launch({headless:true});
  for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
   const context=await browser.newContext({viewport}),p=await context.newPage();let unlocked=false,clocked=false,ops=[],errors=[];p.on('pageerror',e=>errors.push(String(e)));
   const ok=(route,status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
   await context.route(origin+'/**',async route=>{
    const u=new URL(route.request().url());
    if(u.pathname==='/HobbyCorner/private/session')return ok(route,200,{status:'AUTHENTICATED',session:{employeeId:'7',tools:[],idleUntil:Date.now()+900000,expiresAt:Date.now()+1800000}});
    if(u.pathname===base+'logout'){unlocked=false;return ok(route,200,{status:'LOCKED'})}
    if(u.pathname===base+'unlock'){assert.deepEqual(route.request().postDataJSON(),{pin:'0123'});unlocked=true;return ok(route,200,{status:'UNLOCKED',employee:{employeeId:'7',name:'Fixture'},expiresAt:Date.now()+600000})}
    if(u.pathname===base+'operation'){
     assert.ok(unlocked);const x=route.request().postDataJSON();assert.deepEqual(Object.keys(x),['operation','input']);ops.push(x.operation);
     if(x.operation==='read')return ok(route,200,{status:'AUTHORIZED',data:{schema:'hc.timeclock.employee-attendance/1',clockedIn:clocked,punchAvailable:true,revision:'a'.repeat(64),openEntry:clocked?{id:'1',clockIn:'2026-12-11T20:00:00Z',updatedAt:'2026-12-11T20:00:00.000001Z'}:null,entries:[],weeks:[{start:'2026-12-06',end:'2026-12-12',workedMinutes:60,regularMinutes:60,overtimeMinutes:0}]}});
     if(x.operation==='clock-in'||x.operation==='clock-out'){assert.equal(x.input.expectedRevision,'a'.repeat(64));assert.match(x.input.requestId,/^[a-f0-9-]{36}$/);clocked=x.operation==='clock-in';return ok(route,200,{status:'AUTHORIZED',data:{status:'verified',requestId:x.input.requestId,operation:x.operation}})}
     if(x.operation==='schedule')return ok(route,200,{status:'AUTHORIZED',data:{schema:'hc.timeclock.employee-schedule/1',shifts:[{date:'2026-12-12',start:'09:00:00',end:'17:30:00',status:'SCHEDULED'}]}});
     if(x.operation==='pto')return ok(route,200,{status:'AUTHORIZED',data:{schema:'hc.timeclock.employee-pto/1',requests:[{startDate:'2026-12-13',endDate:'2026-12-13',usePto:true,requestedHours:'2',status:'APPROVED'}]}});
    }
    const r=await fetch(local+u.pathname+u.search,{method:route.request().method(),redirect:'manual'});return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()});
   });
   try{
    await p.goto(origin+home);await p.locator('#hc-personal-pin:not([disabled])').waitFor({state:'visible'});assert.equal(ops.length,0);
    await p.locator('#hc-personal-pin').fill('0123');await p.locator('#hc-personal-pin-form button').click();
    await p.locator('#hc-tc-in:not([disabled])').waitFor({state:'visible'});assert.equal(await p.locator('#hc-tc-status').textContent(),'Clocked out');
    await p.locator('#hc-tc-in').click();await p.locator('#hc-tc-out:not([disabled])').waitFor({state:'visible'});
    await p.locator('#hc-tc-out').click();await p.locator('#hc-tc-in:not([disabled])').waitFor({state:'visible'});
    await p.locator('#hc-tc-schedule').click();await p.locator('#hc-tc-extra').getByText('My schedule',{exact:true}).waitFor();
    await p.locator('#hc-tc-pto').click();await p.locator('#hc-tc-extra').getByText('My PTO & time off',{exact:true}).waitFor();
    await p.locator('#hc-personal-lock').click();await p.locator('#hc-personal-content').waitFor({state:'hidden'});assert.equal(await p.locator('#hc-tc-history').textContent(),'');assert.equal(await p.locator('#hc-tc-extra').textContent(),'');
    assert.deepEqual(ops,['read','clock-in','read','clock-out','read','schedule','pto']);assert.deepEqual(errors,[]);
   }finally{await context.close()}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
});
