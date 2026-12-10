import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
import {createCommissioningDashboard} from '../shared-web/commissioning-dashboard.mjs';
import {chromium} from 'playwright';
test('live Settings adds accessible security tab and never displays synthetic records or enables writes',()=>{
 const page=createPublicMounts().get('/admin/settings/');
 assert.equal(page.type,'text/html');
 const html=page.body;
 assert.match(html,/id="security-tab" aria-controls="security-panel"/);
 for(const id of ['computer-authorization','role-management','session-settings','security-history','live-panel','test-panel'])assert.match(html,new RegExp('id="'+id+'"'));
 const section=html.slice(html.indexOf('id="security-panel"'),html.indexOf('id="test-panel"'));
 for(const match of section.matchAll(/<(?:button|input|select)\b[^>]*>/g))assert.match(match[0],/\bdisabled\b/);
 assert.doesNotMatch(section,/mock-e1|Avery Example|Morgan Sample|Fictional administrator/);
 assert.match(html,/Notification testing/);assert.match(html,/Special Orders settings/);
 assert.match(page.csp,/connect-src https:\/\/timcorp-projects.com\/HobbyCorner\/private\/session/);
});
test('existing tab controller supports three tabs, keyboard navigation and preserved notification filter',()=>{
 const html=createPublicMounts().get('/admin/settings/').body;
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1],events={};
 const panels=['live','security','test'].map(id=>({id:id+'-panel',hidden:true}));
 const tabs=panels.map((p,i)=>({tabIndex:-1,attrs:{'aria-controls':p.id},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},addEventListener(k,f){events[i+':'+k]=f},focus(){this.focused=true}}));
 const tool={value:'timeclock',addEventListener(k,f){events[k]=f}},event={value:'',options:[{value:''},{value:'timeclock.open-shift'},{value:'special-order.ready'}]};
 const root={querySelectorAll:()=>tabs,querySelector:id=>id==='#tool'?tool:id==='#event'?event:panels.find(p=>'#'+p.id===id)};
 vm.runInNewContext(script,{document:{querySelector:()=>root}});
 assert.deepEqual(panels.map(p=>p.hidden),[false,true,true]);assert.equal(event.options[2].hidden,true);
 events['0:keydown']({key:'ArrowRight',preventDefault(){}});assert.deepEqual(panels.map(p=>p.hidden),[true,false,true]);assert.equal(tabs[1].focused,true);
 events['1:keydown']({key:'End',preventDefault(){}});assert.deepEqual(panels.map(p=>p.hidden),[true,true,false]);
 events['0:click']();assert.deepEqual(panels.map(p=>p.hidden),[false,true,true]);
});
test('Chromium Settings tabs and role page stay fail-closed when Security APIs are unavailable',async t=>{
 const server=createCommissioningDashboard({gatewaySession:true});
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const local='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),calls=[],errors=[];
 t.after(async()=>{await context.close();await browser.close();await new Promise(resolve=>server.close(resolve))});page.on('pageerror',e=>errors.push(String(e)));
 await context.route('https://timcorp-projects.com/HobbyCorner/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/HobbyCorner/private/security/')){
   calls.push({method:route.request().method(),path:url.pathname});
   return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({status:'UNAVAILABLE'})});
  }
  const response=await fetch(local+url.pathname+url.search,{method:route.request().method()});
  return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
 });
 const waiting=['devices','roles'].map(route=>page.waitForResponse(r=>new URL(r.url()).pathname==='/HobbyCorner/private/security/'+route));
 const response=await page.goto('https://timcorp-projects.com/HobbyCorner/admin/settings/');assert.equal(response.status(),200);
 await page.locator('#security-tab').click();
 const protectedResponses=await Promise.all(waiting);assert.deepEqual(protectedResponses.map(r=>r.status()),[503,503]);
 await page.locator('#security-panel').waitFor({state:'visible'});assert.equal(await page.locator('#security-static-fallback').isVisible(),false);
 assert.equal(await page.locator('#security-admin-live').isVisible(),true);
 assert.match(await page.locator('#security-admin-live').textContent(),/Security administration unavailable or not authorized/);
 assert.match(await page.locator('#security-admin-live').textContent(),/Device records unavailable or not authorized/);
 assert.match(await page.locator('#security-admin-live').textContent(),/Role records unavailable or not authorized/);
 assert.doesNotMatch(await page.locator('#security-admin-live').textContent(),/Morgan Sample|Fictional administrator/);
 assert.deepEqual(calls.map(x=>x.path).sort(),['/HobbyCorner/private/security/devices','/HobbyCorner/private/security/roles']);
 await page.locator('#test-tab').click();assert.equal(await page.locator('#test-panel').isVisible(),true);
 await page.locator('#live-tab').click();assert.match(await page.locator('#live-panel').textContent(),/Special Orders settings/);
 assert.deepEqual(errors,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
});
