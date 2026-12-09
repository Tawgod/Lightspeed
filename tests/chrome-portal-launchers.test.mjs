import test from 'node:test';
import assert from 'node:assert/strict';
import {WEBSITE_BASE,destinations,renderPortalNavigation} from '../extension/shared-ui/portal-launchers.mjs';
function render(){
 const children=[];const nav={ownerDocument:{createElement:tag=>({tag})},replaceChildren(){children.length=0},setAttribute(){},append(x){children.push(x)}};
 renderPortalNavigation(nav);return children;
}
const admitted=['/','/employee/','/tools/product-manager/','/tools/inventory-counting/','/tools/product-scanner/','/tools/labels/','/admin/settings/','/tools/special-orders/','/tools/preorders/','/tools/gw-preorders/','/tools/receiving/','/tools/rewards/','/downloads/','/tools/split-recall/'];
test('only exact deployed HTML mounts and dashboard/employee are linked',()=>{
 const links=render().filter(x=>x.tag==='a');
 assert.equal(WEBSITE_BASE,'https://timcorp-projects.com/HobbyCorner');
 assert.deepEqual(links.map(x=>x.href).sort(),admitted.map(p=>WEBSITE_BASE+p).sort());
 assert.ok(links.every(x=>x.rel==='noopener noreferrer'&&x.target==='_blank'&&!/[?#]/.test(x.href)));
});
test('no implication of business authority: shells labeled and absent tools disabled',()=>{
 const rows=render();assert.equal(rows.length,19);
 assert.equal(new Set(destinations.map(x=>x.id)).size,19);
 for(const d of destinations.filter(d=>d.state==='unavailable')){
  const row=rows.find(x=>x.textContent===d.label+' — unavailable');assert.ok(row?.disabled);assert.equal(row.href,undefined);
 }
 assert.equal(rows.filter(x=>x.textContent.includes('tools pending')).length,10);
 assert.ok(rows.some(x=>x.textContent==='Avery Labels — interface only'));
 assert.ok(rows.some(x=>x.textContent==='Downloads — library (no package yet)'));
 assert.ok(Object.isFrozen(destinations)&&destinations.every(Object.isFrozen));
});
test('offline rendering is local and repeatable, without session or provider requests',()=>{
 const old=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('Unexpected network')};
 try{assert.deepEqual(render(),render());assert.equal(calls,0);}finally{globalThis.fetch=old;}
});
