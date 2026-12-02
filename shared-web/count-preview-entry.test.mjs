import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewedCountMount,createCountPreview} from './count-preview-entry.mjs';
test('Count Test6 immutable artifact and allocated route',async t=>{
 const m=reviewedCountMount();assert.equal(m.sourceRevision,'2e5841388c296b67ea72d95e145dfd0fa873569c');assert.equal(Buffer.byteLength(m.html),68407);
 assert.throws(()=>createCountPreview({fixtureOnly:false}));
 const server=createCountPreview({publicOrigin:'https://example.invalid',basePath:'/HobbyCorner',fixtureOnly:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const get=p=>fetch('http://127.0.0.1:'+server.address().port+'/HobbyCorner'+p);
 const d=await(await get('/portal-api/v1/routes')).json();assert.equal(d.routes.find(x=>x.id==='inventory').state,'interactive-preview');
 const response=await get('/portal-assets/inventory/frame.html');assert.equal(await response.text(),m.html);assert.match(response.headers.get('content-security-policy'),/form-action 'none'/);
});
