import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildProductManagerShell} from './build-shell.mjs';
test('deterministic standalone shell matches reviewed checked-in artifact and CSP hashes',()=>{
 const b=buildProductManagerShell();assert.equal(b.html,readFileSync(new URL('./Product_Manager_Shell.html',import.meta.url),'utf8'));
 assert.equal(b.scriptHash,createHash('sha256').update(b.script).digest('base64'));assert.equal(b.styleHash,createHash('sha256').update(b.css).digest('base64'));
 assert.match(b.html,/connect-src 'none'/);assert.doesNotMatch(b.html,/<script[^>]+src=|<link[^>]+href=|<iframe|localStorage|sessionStorage|indexedDB/i);
 assert.doesNotMatch(b.script,/fixture-runtime|catalogJanuaryLookup|fixturePin|fetch\s*\(/);assert.doesNotThrow(()=>new Function(b.script));
});
