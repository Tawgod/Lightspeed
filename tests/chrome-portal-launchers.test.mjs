import test from 'node:test';
import assert from 'node:assert/strict';
import {WEBSITE_BASE,destinations,renderPortalNavigation} from '../extension/shared-ui/portal-launchers.mjs';
function render(){
 const children=[];const nav={ownerDocument:{createElement:tag=>({tag})},replaceChildren(){children.length=0},setAttribute(){},append(x){children.push(x)}};
 renderPortalNavigation(nav);return children;
}
test('only admitted website routes are enabled at exact permanent prefix',()=>{
 const links=render().filter(x=>x.tag==='a');
 assert.deepEqual(links.map(x=>x.href),[WEBSITE_BASE+'/',WEBSITE_BASE+'/employee/']);
 assert.equal(WEBSITE_BASE,'https://timcorp-projects.com/HobbyCorner');
 assert.ok(links.every(x=>x.rel==='noopener noreferrer'&&x.target==='_blank'));
});
test('allocated tools remain visible but disabled, with no guessed route or download link',()=>{
 const rows=render();assert.equal(rows.length,19);
 assert.equal(new Set(destinations.map(x=>x.id)).size,19);
 for(const d of destinations.filter(d=>!d.available)){
  const row=rows.find(x=>x.textContent===d.label+' — unavailable');
  assert.ok(row?.disabled);assert.equal(row.href,undefined);
 }
 assert.ok(Object.isFrozen(destinations)&&destinations.every(Object.isFrozen));
});
test('offline rendering is local and repeatable, without route discovery or provider requests',()=>{
 const old=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('Unexpected network')};
 try{assert.deepEqual(render(),render());assert.equal(calls,0);}finally{globalThis.fetch=old;}
});
