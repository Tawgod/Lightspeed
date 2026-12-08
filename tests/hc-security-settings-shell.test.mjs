import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
test('live Settings adds accessible security tab and never displays synthetic records or enables writes',()=>{
 const page=createPublicMounts().get('/admin/settings/');
 assert.equal(page.type,'text/html');
 const html=page.body;
 assert.match(html,/id="security-tab" aria-controls="security-panel"/);
 for(const id of ['computer-authorization','role-management','session-settings','security-history','live-panel','test-panel'])assert.match(html,new RegExp('id="'+id+'"'));
 const section=html.slice(html.indexOf('id="security-panel"'),html.indexOf('id="test-panel"'));
 for(const match of section.matchAll(/<(?:button|input|select)\b[^>]*>/g))assert.match(match[0],/\bdisabled\b/);
 assert.doesNotMatch(section,/mock-e1|Avery Example|Morgan Sample|Fictional administrator/);
 assert.match(html,/Notification testing/);assert.match(html,/Special Orders settings/);
 assert.match(page.csp,/connect-src https:\/\/timcorp-projects.com\/HobbyCorner\/private\/session/);
});
test('existing tab controller supports three tabs, keyboard navigation and preserved notification filter',()=>{
 const html=createPublicMounts().get('/admin/settings/').body;
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1],events={};
 const panels=['live','security','test'].map(id=>({id:id+'-panel',hidden:true}));
 const tabs=panels.map((p,i)=>({tabIndex:-1,attrs:{'aria-controls':p.id},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},addEventListener(k,f){events[i+':'+k]=f},focus(){this.focused=true}}));
 const tool={value:'timeclock',addEventListener(k,f){events[k]=f}},event={value:'',options:[{value:''},{value:'timeclock.open-shift'},{value:'special-order.ready'}]};
 const root={querySelectorAll:()=>tabs,querySelector:id=>id==='#tool'?tool:id==='#event'?event:panels.find(p=>'#'+p.id===id)};
 vm.runInNewContext(script,{document:{querySelector:()=>root}});
 assert.deepEqual(panels.map(p=>p.hidden),[false,true,true]);assert.equal(event.options[2].hidden,true);
 events['0:keydown']({key:'ArrowRight',preventDefault(){}});assert.deepEqual(panels.map(p=>p.hidden),[true,false,true]);assert.equal(tabs[1].focused,true);
 events['1:keydown']({key:'End',preventDefault(){}});assert.deepEqual(panels.map(p=>p.hidden),[true,true,false]);
 events['0:click']();assert.deepEqual(panels.map(p=>p.hidden),[false,true,true]);
});
