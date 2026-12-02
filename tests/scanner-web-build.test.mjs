import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {Script} from 'node:vm';
import {createHash} from 'node:crypto';

test('standalone build reproduces checked-in artifact and parses in classic script mode',()=>{
 const dir=mkdtempSync(join(tmpdir(),'scanner-web-test-'));
 try{
  const source=fileURLToPath(new URL('../extension/product-scanner/',import.meta.url));
  const inputs=['scanner-web-build.mjs','scanner-lookup.mjs','scanner-public-lookup.mjs','scanner-lookup-ui.mjs','document-intake.html','document-intake.mjs','document-intake-ui.mjs','webpage-template.mjs','webpage-template-ui.mjs'];
  for(const name of inputs)copyFileSync(join(source,name),join(dir,name));
  const report=JSON.parse(execFileSync(process.execPath,[join(dir,'scanner-web-build.mjs')],{encoding:'utf8'}));
  const html=readFileSync(join(dir,'scanner-web-fixture.html'),'utf8');
  assert.equal(html,readFileSync(join(source,'scanner-web-fixture.html'),'utf8'));
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,1);new Script(scripts[0][1]);
  assert.equal(report.bytes,Buffer.byteLength(html));
  assert.equal(report.sha256,createHash('sha256').update(html).digest('hex'));
  assert.equal(report.scriptSha256,createHash('sha256').update(scripts[0][1]).digest('base64'));
  assert.ok(!scripts[0][1].includes('URL.createObjectURL'));
  assert.match(html,/<button type="button" disabled>Find product/);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
