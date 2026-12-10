import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewedToolMounts,createToolPreview} from './tool-preview-entry.mjs';
test('owner tool exact bytes and script pins',()=>{
 assert.deepEqual(reviewedToolMounts().map(x=>x.routeId),['products','orders','receiving']);
 assert.throws(()=>createToolPreview({fixtureOnly:false}));
});
for(const basePath of ['/HobbyCorner','']){
 test('owner tool route composition '+(basePath||'/'),async t=>{
 const server=createToolPreview({publicOrigin:'https://example.invalid',basePath,fixtureOnly:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const get=path=>fetch('http://127.0.0.1:'+server.address().port+basePath+path);
 const d=await(await get('/portal-api/v1/routes')).json();
 for(const m of reviewedToolMounts()){
 const row=d.routes.find(x=>x.id===m.routeId);assert.equal(row.state,'interactive-preview');assert.equal(row.sourceRevision,m.sourceRevision);
 assert.equal((await get(row.path)).status,200);
 const response=await get('/portal-assets/'+m.routeId+'/frame.html');assert.equal(await response.text(),m.html);assert.match(response.headers.get('content-security-policy'),/connect-src 'none'/);
 }
 assert.equal(d.routes.find(x=>x.id==='settings').state,'interactive-preview');assert.equal(d.routes.find(x=>x.id==='timeclock').state,'shell-preview');
 });
}
