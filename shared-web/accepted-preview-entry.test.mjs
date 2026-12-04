import test from 'node:test';import assert from 'node:assert/strict';import {createAcceptedPreview} from './accepted-preview-entry.mjs';
for(const basePath of ['/HobbyCorner',''])test('combined accepted fixture routes '+basePath,async t=>{
 const server=createAcceptedPreview({publicOrigin:'https://preview.invalid',basePath,fixtureOnly:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const get=p=>fetch('http://127.0.0.1:'+server.address().port+basePath+p);
 const d=await(await get('/portal-api/v1/routes')).json();for(const id of ['settings','products','orders','receiving','timeclock','attendance','inventory']){const row=d.routes.find(r=>r.id===id);assert.equal(row.state,'interactive-preview');assert.equal((await get(row.path)).status,200);assert.match((await get('/portal-assets/'+id+'/frame.html')).headers.get('content-security-policy'),/connect-src 'none'/);}
 assert.equal((await get('/api/hc/v1/products/P')).status,503);
});
