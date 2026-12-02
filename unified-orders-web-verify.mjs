import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {buildOrdersFrame} from './unified-orders-web-build.mjs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const sha=(s,encoding='hex')=>createHash('sha256').update(s,'utf8').digest(encoding);
const gitBlob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s,'utf8').digest('hex');
export function loadVerifiedOrdersWebMounts(){
 const m=JSON.parse(read('unified-orders-web-manifest.json'));
 for(const [name,blob] of Object.entries(m.sourceFiles))assert.equal(gitBlob(read(name)),blob,name);
 const inputs={html:read('special-orders.html'),alpha:read('special-orders-alpha-ui.mjs'),review:read('special-orders-review.mjs'),receiving:read('special-orders-receiving.mjs'),fixture:read('unified-orders-web-fixture.mjs')};
 return m.artifacts.map(a=>{
  const built=buildOrdersFrame({route:a.routeId,...inputs}),html=read(a.file);
  assert.equal(built.html,html,a.file);
  assert.equal(Buffer.byteLength(html),a.bytes);
  assert.equal(gitBlob(html),a.gitBlob);
  assert.equal(sha(html),a.sha256);
  assert.deepEqual([sha(built.script,'base64')],a.scriptHashes);
  new Function(built.script);
  return {routeId:a.routeId,owner:m.owner,sourceRevision:m.sourceRevision,mode:m.mode,html,sha256:a.sha256,scriptHashes:a.scriptHashes};
 });
}
const mounts=loadVerifiedOrdersWebMounts();
for(const m of mounts)console.log(m.routeId,m.sourceRevision,m.sha256,m.scriptHashes.join(','));
