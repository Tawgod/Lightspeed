import test from 'node:test';
import assert from 'node:assert/strict';
import {PREVIEW_BASE,DIRECTORY_URL,destinations,resolveFixtureRoutes,readFixtureRoutes,renderFixtureNavigation} from '../extension/shared-ui/portal-launchers.mjs';
const settings={id:'settings',path:'/admin/settings/',previewUrl:PREVIEW_BASE+'/admin/settings/',state:'interactive-preview',navigable:true,productionActivated:false,sourceRevision:'d'.repeat(40)};
const directory=routes=>({schemaVersion:1,mode:'fictional-only',routes});
test('only fixed allocated previews become navigable; downloads remains locked',()=>{
 const downloads={id:'downloads',path:'/downloads/',previewUrl:PREVIEW_BASE+'/downloads/',state:'locked',navigable:true,productionActivated:false};
 const rows=resolveFixtureRoutes(directory([settings,downloads,{...settings,id:'unknown'}]));
 assert.equal(rows.size,2);assert.equal(rows.get('settings').url,settings.previewUrl);assert.equal(rows.get('downloads').state,'locked');
 assert.ok(destinations.some(d=>d.id==='products'));assert.ok(destinations.some(d=>d.id==='po-companion'&&d.path===null));
});
test('rejects duplicate IDs, production, wrong mode, prefix, pending and unverified revision',()=>{
 assert.equal(resolveFixtureRoutes(directory([settings,settings])).size,0);
 assert.equal(resolveFixtureRoutes({...directory([settings]),mode:'actual'}).size,0);
 for(const row of [{...settings,productionActivated:true},{...settings,previewUrl:'https://evil.example/'},{...settings,path:'/admin/settings'},{...settings,sourceRevision:null},{...settings,state:'pending'},{...settings,navigable:false}])assert.equal(resolveFixtureRoutes(directory([row])).size,0);
});
test('directory fetch sends no credentials or context and rejects redirects or errors',async()=>{
 const response={ok:true,url:DIRECTORY_URL,headers:{get:()=> 'application/json; charset=utf-8'},text:async()=>JSON.stringify(directory([settings]))};
 const valid=await readFixtureRoutes(async(url,opts)=>{assert.equal(url,DIRECTORY_URL);assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.body,undefined);return response});
 assert.equal(valid.size,1);
 for(const r of [{...response,ok:false},{...response,url:'https://other.example/'},{...response,headers:{get:()=> 'text/html'}},{...response,text:async()=>'{invalid'}])assert.equal((await readFixtureRoutes(async()=>r)).size,0);
 assert.equal((await readFixtureRoutes(async()=>{throw Error('offline')})).size,0);
});
test('navigation labels interactive vs shell vs locked and never renders arbitrary links',()=>{
 const children=[];const nav={replaceChildren(){children.length=0},setAttribute(){},append(x){children.push(x)}};
 const previous=globalThis.document;globalThis.document={createElement:tag=>({tag})};
 try{
  const available=resolveFixtureRoutes(directory([settings,{id:'products',path:'/tools/product-manager/',previewUrl:PREVIEW_BASE+'/tools/product-manager/',state:'shell-preview',navigable:true,productionActivated:false}]));
  available.set('split',{url:'https://evil.example/',state:'interactive-preview'});
  renderFixtureNavigation(nav,available);
  assert.ok(children.find(x=>x.textContent==='Administration Settings — test preview').href===settings.previewUrl);
  assert.ok(children.find(x=>x.textContent==='Product Manager — shell only').href===PREVIEW_BASE+'/tools/product-manager/');
  assert.ok(children.find(x=>x.textContent==='Split / Recall — unavailable').disabled);
  assert.ok(children.every(x=>!x.href||x.href.startsWith(PREVIEW_BASE+'/')));
 }finally{globalThis.document=previous;}
});
