import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
for(const file of ['ui.mjs','portal-ui.mjs','inventory-count-test-6.html','inventory-count-test-6-portal.html']){
 test(file+' explicit scan click/Enter once, no implicit submit or held key',()=>{
  const source=readFileSync(new URL(file,import.meta.url),'utf8');
  const match=source.match(/function bindScanSubmission\([\s\S]*?\n\}(?=\nbindScanSubmission)/);
  assert.ok(match);
  const bind=vm.runInNewContext(match[0]+'\nbindScanSubmission');
  const button={disabled:false},scan={querySelector:()=>button},code={},qty={};
  let count=0,prevented=0;const event=(extra={})=>({preventDefault(){prevented++},...extra});
  bind(scan,code,qty,()=>count++);
  assert.equal(button.type,'button');
  button.onclick(event());assert.equal(count,1);
  scan.onsubmit(event());assert.equal(count,1);
  code.onkeydown(event({key:'Enter'}));assert.equal(count,2);
  qty.onkeydown(event({key:'Enter'}));assert.equal(count,3);
  code.onkeydown(event({key:'Enter',repeat:true}));assert.equal(count,3);
  code.onkeydown(event({key:'Enter',isComposing:true}));assert.equal(count,3);
  code.onkeydown(event({key:'a'}));assert.equal(count,3);
  button.disabled=true;button.onclick(event());qty.onkeydown(event({key:'Enter'}));assert.equal(count,3);
  assert.equal(prevented,7);
 });
}
