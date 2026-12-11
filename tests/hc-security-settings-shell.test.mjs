import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
import {createCommissioningDashboard} from '../shared-web/commissioning-dashboard.mjs';
import {chromium} from 'playwright';

test('Settings shell presents Owner-password contract and discloses unsupported security areas',()=>{
 const page=createPublicMounts().get('/admin/settings/');assert.equal(page.type,'text/html');const html=page.body;
 assert.match(html,/id="security-tab" aria-controls="security-panel"/);
 for(const id of ['computer-authorization','role-management','session-settings','security-history','live-panel','test-panel'])assert.match(html,new RegExp('id="'+id+'"'));
 const section=html.slice(html.indexOf('id="security-panel"'),html.indexOf('id="test-panel"'));
 for(const match of section.matchAll(/<(?:button|input|select)\b[^>]*>/g))assert.match(match[0],/\bdisabled\b/);
 assert.doesNotMatch(section,/mock-e1|Avery Example|Morgan Sample|Fictional administrator/);
 assert.match(section,/Owner password is separate from employee PIN sign-in/);
 assert.match(section,/Device enrollment, session policy and audit history are not exposed/);
 assert.match(html,/Notification testing/);assert.match(html,/Special Orders settings/);
 assert.ok(page.csp.includes('https://timcorp-projects.com/HobbyCorner/private/security/owner/login'));
 assert.doesNotMatch(page.csp,/private\/security\/device\//);
});

test('existing tab controller supports three tabs, keyboard navigation and preserved notification filter',()=>{
 const html=createPublicMounts().get('/admin/settings/').body,script=html.match(/<script>([\s\S]*?)<\/script>/)[1],events={};
 const panels=['live','security','test'].map(id=>({id:id+'-panel',hidden:true}));
 const tabs=panels.map((p,i)=>({tabIndex:-1,attrs:{'aria-controls':p.id},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},addEventListener(k,f){events[i+':'+k]=f},focus(){this.focused=true}}));
 const tool={value:'timeclock',addEventListener(k,f){events[k]=f}},event={value:'',options:[{value:''},{value:'timeclock.open-shift'},{value:'special-order.ready'}]};
 const root={querySelectorAll:()=>tabs,querySelector:id=>id==='#tool'?tool:id==='#event'?event:panels.find(p=>'#'+p.id===id)};
 vm.runInNewContext(script,{document:{querySelector:()=>root}});
 assert.deepEqual(panels.map(p=>p.hidden),[false,true,true]);assert.equal(event.options[2].hidden,true);
 events['0:keydown']({key:'ArrowRight',preventDefault(){}});assert.deepEqual(panels.map(p=>p.hidden),[true,false,true]);assert.equal(tabs[1].focused,true);
 events['1:keydown']({key:'End',preventDefault(){}});assert.deepEqual(panels.map(p=>p.hidden),[true,true,false]);events['0:click']();assert.deepEqual(panels.map(p=>p.hidden),[false,true,true]);
});

const roleId=randomUUID(),revision=randomUUID(),scope={tenant:'hobby-corner',environment:'test',location:'shop',resourceType:'product',resourceId:'SKU-1',field:'name'};
const rule={toolId:'products',operationId:'catalog.product.read',scope,kind:'grant',expiresAt:null};
const session={status:'AUTHENTICATED',owner:'Owner',expiresAt:4102444800000};
const doc={status:'OK',revision,document:{roles:[{id:roleId,label:'Fixture manager',active:true,rules:[rule]}],memberships:[],individual:[]}};
const options={status:'OK',revision,registryRevision:'r1',employees:[{employeeId:'42',label:'Fixture employee'}],rules:[rule]};
async function fixturePage(t,handler){
 const server=createCommissioningDashboard({gatewaySession:true});await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 if(!existsSync(chromium.executablePath())){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));t.skip('Playwright Chromium executable is not installed in this environment');return null}
 const local='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),calls=[],errors=[];page.setDefaultTimeout(3000);
 t.after(async()=>{await context.close();await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve))});page.on('pageerror',e=>errors.push(String(e)));
 await context.route('https://timcorp-projects.com/HobbyCorner/**',async route=>{const url=new URL(route.request().url());if(url.pathname.startsWith('/HobbyCorner/private/security/')){const path=url.pathname.split('/private/security/')[1];calls.push({method:route.request().method(),path,body:route.request().postData()});return handler(route,path)}const response=await fetch(local+url.pathname+url.search,{method:route.request().method()});return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})});
 const response=await page.goto('https://timcorp-projects.com/HobbyCorner/admin/settings/');assert.equal(response.status(),200);await page.locator('#security-tab').click();return {page,calls,errors};
}
test('Chromium Security page fails closed when Owner service is unavailable',async t=>{
 const fixture=await fixturePage(t,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({status:'UNAVAILABLE'})}));if(!fixture)return;const {page,calls,errors}=fixture;
 await page.getByText('Security administration is not connected.').waitFor();
 assert.equal(await page.locator('#security-admin-live').isVisible(),true);
 assert.match(await page.locator('#security-admin-live').textContent(),/Owner password/);
 assert.equal(await page.locator('#security-admin-live input[type=password]').count(),1);
 assert.deepEqual(calls.map(x=>x.path),['owner/session']);assert.deepEqual(errors,[]);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
});

test('Chromium Owner login loads real role records and preserves the posted Alpha 2 scope',async t=>{
 let previews=0,loggedIn=false;const fixture=await fixturePage(t,route=>{
  const path=new URL(route.request().url()).pathname.split('/private/security/')[1];
  if(path==='owner/session')return loggedIn?route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(session)}):route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({status:'SESSION_REQUIRED'})});
  if(path==='owner/login'){loggedIn=true;return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(session)})}
  if(path==='roles')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(doc)});
  if(path==='role/options')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(options)});
  if(path==='role/preview'){previews++;return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'PREVIEW',previewId:randomUUID(),expiresAt:4102444700000,intent:JSON.parse(route.request().postData()),affectedCount:1})})}
  return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({status:'NOT_FOUND'})});
 });if(!fixture)return;const {page,calls,errors}=fixture;
 await page.locator('#security-admin-live input[type=password]').fill('fixture-only-password');
 await page.getByRole('button',{name:'Sign in as Owner'}).click();
 await page.getByText('Fixture manager',{exact:true}).waitFor();
 assert.equal(await page.locator('#security-admin-live').getByText(/Owner session active/).count(),1);
 await page.getByRole('heading',{name:'Employee assignments'}).waitFor();
 await page.getByText('Fixture employee',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Sign out Owner'}).isVisible(),true);
 assert.equal(await page.getByRole('button',{name:'Sign in as Owner'}).isVisible(),false);
 await page.getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByText(/Live Alpha 2/).waitFor();
 await page.getByLabel('Tool',{exact:true}).selectOption('products');
 await page.getByLabel('Rule type',{exact:true}).selectOption('restrict');
 assert.equal(await page.locator('#security-admin-live input[type=checkbox]:visible').count(),0);
 await page.getByLabel('Rule type',{exact:true}).selectOption('grant');
 assert.equal(await page.locator('#security-admin-live input[type=checkbox]:checked').count(),1);
 await page.getByLabel('Reason').fill('Browser fixture preview');
 await page.getByRole('button',{name:'Review change'}).click();
 await page.getByRole('heading',{name:'Confirm security change'}).waitFor();
 assert.equal(previews,1);
 const posted=JSON.parse(calls.find(x=>x.path==='role/preview').body);assert.equal(posted.value.rules[0].scope.environment,'test');
 assert.equal(calls.some(x=>x.path.startsWith('device/')),false);assert.deepEqual(errors,[]);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
});
