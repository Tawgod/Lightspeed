import test from 'node:test';
import assert from 'node:assert/strict';
import {createSettingsPreview,reviewedSettingsMount,settingsRevision} from './settings-entry.mjs';
test('owner Settings v2 exact bytes and script hash',()=>{
 const m=reviewedSettingsMount();assert.equal(m.sourceRevision,settingsRevision);assert.equal(Buffer.byteLength(m.html),22476);assert.equal(m.scriptHashes.length,1);
 assert.throws(()=>createSettingsPreview({fixtureOnly:false}));
});
for(const basePath of ['/HobbyCorner','']){
 test('Settings v2 HTTP composition '+(basePath||'/'),async t=>{
  const server=createSettingsPreview({publicOrigin:'https://example.invalid',basePath,fixtureOnly:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=(path,opts)=>fetch('http://127.0.0.1:'+server.address().port+basePath+path,opts);
  const d=await(await get('/portal-api/v1/routes')).json();const row=d.routes.find(r=>r.id==='settings');assert.equal(row.state,'interactive-preview');assert.equal(row.sourceRevision,settingsRevision);
  const page=await get('/admin/settings/');assert.equal(page.status,200);assert.match(await page.text(),/sandbox="allow-scripts"/);
  const frame=await get('/portal-assets/settings/frame.html');assert.equal(await frame.text(),reviewedSettingsMount().html);assert.match(frame.headers.get('content-security-policy'),/connect-src 'none'/);assert.equal((await get('/portal-api/v1/settings/test-send',{method:'POST'})).status,405);
 });
}
