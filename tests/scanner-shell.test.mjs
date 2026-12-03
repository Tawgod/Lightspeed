import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const html=readFileSync(new URL('../extension/product-scanner/Product_Scanner_Shell.html',import.meta.url),'utf8');
const tags=pattern=>[...html.matchAll(pattern)].map(m=>m[0]);
test('static shell exact permanent navigation and five sections',()=>{
 assert.match(html,/<link rel="canonical" href="https:\/\/timcorp-projects\.com\/HobbyCorner\/tools\/product-scanner\/">/);
 assert.deepEqual([...html.matchAll(/<section id="([^"]+)">/g)].map(m=>m[1]),['lookup','capture','documents','review','templates']);
 const links=[...html.matchAll(/<a href="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(links,['/HobbyCorner/','/HobbyCorner/','/HobbyCorner/employee/','#lookup','#capture','#documents','#review','#templates']);
});
test('no executable script, external resource, submission or business data',()=>{
 assert.doesNotMatch(html,/<(?:script|iframe|object|embed|img|video|audio)\b|\s(?:src|srcset|action|formaction|on\w+)\s*=/i);
 assert.doesNotMatch(html,/url\s*\(|@import|javascript:|railway\.app|fictional-\d/i);
 const csp=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
 for(const d of ["default-src 'none'","script-src 'none'","connect-src 'none'","form-action 'none'","base-uri 'none'"])assert.ok(csp.includes(d));
 const style=html.match(/<style>([\s\S]*?)<\/style>/)[1];assert.ok(csp.includes("'sha256-"+createHash('sha256').update(style).digest('base64')+"'"));
 assert.deepEqual(tags(/<tbody>[\s\S]*?<\/tbody>/g),['<tbody><tr><td class="empty" colspan="4">No results loaded.</td></tr></tbody>','<tbody><tr><td class="empty" colspan="6">No review rows loaded.</td></tr></tbody>']);
});
test('protected controls disabled; only safe local configuration enabled',()=>{
 const inputs=tags(/<(?:input|textarea)\b[^>]*>/g);assert.equal(inputs.filter(t=>!/\bdisabled\b/.test(t)).length,1);assert.match(inputs.find(t=>!/\bdisabled\b/.test(t)),/type="checkbox" id="scanner-document-warnings"/);
 const buttons=tags(/<button\b[^>]*>/g);assert.deepEqual(buttons.filter(t=>!/\bdisabled\b/.test(t)),['<button type="reset">']);
 const selects=tags(/<select\b[^>]*>/g).filter(t=>!/\bdisabled\b/.test(t));assert.deepEqual(selects,['<select id="scanner-document-type">','<select id="scanner-document-separator">','<select>','<select>']);
 assert.match(html,/@media\(max-width:740px\)/);assert.match(html,/overflow:auto/);assert.match(html,/:focus-visible/);
});
