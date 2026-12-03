import test from 'node:test';
import assert from 'node:assert/strict';
import {createSplitFixtureRouter,mountSplitSharedReview,renderSplitSharedReviewFixture} from '../routes/orderSplit.js';

// DOM contract double: no browser or production network; exercises actual UI
// event callbacks and the shared read consumer together.
class Element {
 constructor(tag,doc){this.tag=tag;this.ownerDocument=doc;this.children=[];this.textContent='';this.value='';this.disabled=false;this.checked=false;this.listeners={};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this[k]=v;}
 addEventListener(k,fn){this.listeners[k]=fn;}
 fire(k){this.listeners[k]?.({preventDefault(){}});}
}
const doc={createElement(tag){return new Element(tag,doc)}};
const all=(n,tag)=>[...(n.tag===tag?[n]:[]),...n.children.flatMap(x=>all(x,tag))];
const time='2026-12-01T12:00:00.000Z',source={sourceRevision:'fixture',observedAt:time};
const envelope=(data,complete=true,revision='r1')=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision,complete,observedAt:time,data}});
const c={customerId:'c1',name:'Alex Example'},d={customerId:'c2',name:'Alex Example'};
const rows=['0012','0013','0014'].map((saleId,i)=>({saleId,customerId:'c1',invoiceNumber:'0004'+(2+i),status:'pending'}));
function setup({credit=envelope({customerId:'c1',...source,balanceStatus:'VERIFIED',balance:{amount:'0.00',currency:'USD',basis:'balance'}}),rev='r1',detailStatus=200,searchGet,detailGet}={}){
 const root=doc.createElement('main'),paths=[];
 const get=async p=>{
  paths.push(p);
  if(p.includes('customers/search'))return searchGet?searchGet(p):envelope([c,d],false);
  if(p.endsWith('/customers/c1'))return envelope(c,true,rev);
  if(p.endsWith('/customers/c2'))return envelope(d,true,rev);
  if(p.includes('sales/search'))return envelope(p.includes('customerId=c1')?rows:[],true,rev);
  if(p.endsWith('/customers/c1/credit'))return credit;
  if(p.endsWith('/customers/c2/credit'))return envelope({customerId:'c2',...source,balanceStatus:'UNAVAILABLE',balance:null},false);
  if(p.endsWith('/fulfillments'))return envelope([]);
  if(p.endsWith('/sales/0012'))return detailGet?detailGet():detailStatus===200?envelope({saleId:'0012',customerId:'c1',status:'pending',...source,lines:[{lineId:'0001',productId:'P',variantId:null,quantity:'3',unit:'each'}]}):{status:detailStatus};
  throw Error('Unexpected path '+p);
 };
 const ui=mountSplitSharedReview({root,get});return {ui,root,paths};
}
const selects=root=>all(root,'select').slice(1);
const paragraphs=root=>all(root,'p').map(n=>n.textContent);
const checks=root=>all(root,'input').filter(n=>n.type==='checkbox');
test('same-name results require explicit selection; preserves invoice, line and credit zero; actions disabled',async()=>{
 const {ui,root,paths}=setup();await ui.search('Alex');assert.equal(paths.length,1);assert.deepEqual(all(selects(root)[0],'option').map(x=>x.value),['','c1','c2']);
 await ui.selectCustomer('c1');assert.ok(all(selects(root)[1],'option').some(x=>x.textContent.includes('00042')));assert.ok(paragraphs(root).includes('Customer credit: 0.00 USD'));
 await ui.selectOrder('0012');assert.deepEqual(all(root,'td').map(x=>x.textContent),['P','0001','3 each','Unknown','Unknown']);assert.ok(all(root,'button').filter(x=>['Recall to Register','Partial Pickup','Combine selected orders','Transfer deposit to credit'].includes(x.textContent)).every(x=>x.disabled));
});
test('manual combine selects subset and explicit base, removes invalid base, never executes',async()=>{
 const {ui,root,paths}=setup();await ui.search('Alex');await ui.selectCustomer('c1');const count=paths.length;
 const [a,b,c]=checks(root);a.checked=true;a.fire('change');assert.equal(selects(root)[2].disabled,true);
 b.checked=true;b.fire('change');const base=selects(root)[2];assert.deepEqual(all(base,'option').map(x=>x.value),['','0012','0013']);
 base.value='0012';base.fire('change');assert.ok(paragraphs(root).some(x=>x.includes('Base: 00042')&&x.includes('Unselected visible orders: 00044')));
 a.checked=false;a.fire('change');assert.equal(base.value,'');assert.equal(base.disabled,true);assert.equal(c.checked,false);assert.equal(paths.length,count);
 await ui.selectCustomer('c2');assert.equal(checks(root).length,0);assert.equal(base.value,'');
});
test('scope revision change clears old search and all selected state',async()=>{
 const {ui,root}=setup({rev:'r2'});await ui.search('Alex');await ui.selectCustomer('c1');assert.ok(selects(root).every(x=>x.disabled));assert.ok(paragraphs(root).some(x=>x.includes('changed')));
});
test('unavailable credit is distinct from zero and leaves read-only order review available',async()=>{
 const {ui,root}=setup({credit:envelope({customerId:'c1',...source,balanceStatus:'UNAVAILABLE',balance:null},false)});await ui.search('Alex');await ui.selectCustomer('c1');assert.ok(paragraphs(root).includes('Customer credit: unavailable'));assert.equal(selects(root)[1].disabled,false);
});
test('denied credit clears protected customer and order information',async()=>{
 const {ui,root}=setup({credit:{status:403}});await ui.search('Alex');await ui.selectCustomer('c1');assert.ok(selects(root).every(x=>x.disabled));assert.equal(all(root,'h2')[0].textContent,'Select a customer');assert.equal(checks(root).length,0);
});
test('denied order detail clears protected data',async()=>{
 const {ui,root}=setup({detailStatus:403});await ui.search('Alex');await ui.selectCustomer('c1');await ui.selectOrder('0012');assert.ok(selects(root).every(x=>x.disabled));assert.equal(checks(root).length,0);
});
test('query edits invalidate pending customer search, destroy clears root',async()=>{
 let resolve;const {ui,root}=setup({searchGet:()=>new Promise(x=>resolve=x)});const pending=ui.search('Alex');all(root,'input')[0].fire('input');resolve(envelope([c]));await pending;assert.equal(selects(root)[0].disabled,true);ui.destroy();assert.equal(root.children.length,0);
});
test('changing customer while detail is pending discards stale results',async()=>{
 let resolve;const {ui,root}=setup({detailGet:()=>new Promise(x=>resolve=x)});await ui.search('Alex');await ui.selectCustomer('c1');const pending=ui.selectOrder('0012');await ui.selectCustomer('c2');resolve(envelope({saleId:'0012',customerId:'c1',status:'pending',...source,lines:[]}));await pending;assert.equal(all(root,'table').length,0);assert.equal(checks(root).length,0);assert.ok(paragraphs(root).includes('Customer credit: unavailable'));
});
test('invalid customer and sale choice do not trigger unapproved reads',async()=>{
 const {ui,paths}=setup();await ui.search('Alex');await ui.selectCustomer('not-listed');assert.equal(paths.length,1);await ui.selectOrder('0012');assert.equal(paths.length,1);
});
test('shared review fixture is fictional and browser script parses without effects',()=>{
 const html=renderSplitSharedReviewFixture();assert.match(html,/FICTIONAL TEST/);assert.match(html,/Manual combine/);const script=html.split('<script>')[1].split('</script>')[0];assert.doesNotThrow(()=>new Function(script));assert.doesNotMatch(script,/\bfetch\s*\(|postMessage\s*\(|location\s*=/);
});
test('existing fixture route remains disabled by default and explicit mode only',()=>{
 const fixtureRouter=createSplitFixtureRouter({sharedReview:true});
 const route=fixtureRouter.stack.find(x=>x.route?.path==='/fixture').route.stack[0].handle;
 let status=200,body;const res={set(){return this},status(s){status=s;return this},end(){},type(){return this},send(s){body=s;}};
 route({},res);assert.equal(status,404);assert.equal(body,undefined);
 const enabled=createSplitFixtureRouter({enabled:true,sharedReview:true});
 enabled.stack.find(x=>x.route?.path==='/fixture').route.stack[0].handle({},res);
 assert.match(body,/shared review fixture/);
});

test('suggestions preserve same-name identities, sort, coverage and explicit selection',async()=>{
 const root=doc.createElement('main'),calls=[];
 const people=[{customerId:'a',name:'Zoe'},{customerId:'b',name:'Alex'},{customerId:'c',name:'Alex'}];
 const get=async p=>{calls.push(p);if(p.includes('customers/search'))return envelope(people,false);
 const id=p.includes('sales/search')?p.split('customerId=')[1].split('&')[0]:p.split('/').pop();
 if(p.includes('sales/search'))return envelope([{saleId:id+'01',customerId:id,status:'pending'},{saleId:id+'02',customerId:id,status:'parked'},{saleId:id+'03',customerId:id,status:'closed'}],id!=='c');
 if(p.endsWith('/credit'))return envelope({customerId:'b',...source,balanceStatus:'UNAVAILABLE',balance:null},false);
 return envelope(people.find(x=>x.customerId===id));};
 const ui=mountSplitSharedReview({root,get});await ui.search('example');assert.equal(calls.length,1);
 await ui.discoverSuggestions();assert.equal(calls.length,7);
 const suggested=()=>all(root,'button').filter(x=>x.textContent.includes('candidate orders'));
 assert.deepEqual(suggested().map(x=>x.textContent.split(' — ')[1]),['b','c','a']);
 assert.ok(paragraphs(root).some(x=>x.includes('Incomplete coverage')&&x.includes('3 of 3')));
 assert.ok(suggested()[1].textContent.includes('incomplete order coverage'));
 const sort=all(root,'select')[0];sort.value='desc';sort.fire('change');assert.deepEqual(suggested().map(x=>x.textContent.split(' — ')[1]),['a','b','c']);
 assert.equal(checks(root).length,0);await ui.selectCustomer('b');assert.equal(checks(root).length,2);assert.ok(checks(root).every(x=>!x.checked));
 ui.clear();assert.equal(suggested().length,0);
});
test('suggestion discovery caps reads at 20 customers and reports remaining coverage',async()=>{
 const root=doc.createElement('main'),people=Array.from({length:21},(_,i)=>({customerId:'c'+i,name:'Name '+String(i).padStart(2,'0')}));let calls=0;
 const get=async p=>{calls++;if(p.includes('customers/search'))return envelope(people);if(p.includes('sales/search'))return envelope([]);return envelope(people.find(x=>p.endsWith('/'+x.customerId)));};
 const ui=mountSplitSharedReview({root,get});await ui.search('Name');await ui.discoverSuggestions();assert.equal(calls,41);assert.ok(paragraphs(root).some(x=>x.includes('Incomplete coverage')&&x.includes('20 of 21')));
});
test('denied suggestion read clears all customer information and stops discovery',async()=>{
 const root=doc.createElement('main');let calls=0;const ui=mountSplitSharedReview({root,get:async p=>{calls++;return p.includes('customers/search')?envelope([c,d]):{status:403};}});
 await ui.search('Alex');await ui.discoverSuggestions();assert.equal(calls,2);assert.ok(selects(root).every(x=>x.disabled));assert.ok(paragraphs(root).some(x=>x.includes('Access denied')));
});
test('clearing during discovery prevents delayed suggestions from being shown',async()=>{
 const root=doc.createElement('main');let resolve;
 const ui=mountSplitSharedReview({root,get:async p=>p.includes('customers/search')?envelope([c]):p.includes('sales/search')?new Promise(r=>resolve=r):envelope(c)});
 await ui.search('Alex');const pending=ui.discoverSuggestions();while(!resolve)await Promise.resolve();ui.clear();resolve(envelope(rows));await pending;
 assert.equal(all(root,'button').filter(x=>x.textContent.includes('candidate orders')).length,0);
});

test('withdrawn customer selection cannot start dependent sale search',async()=>{
 const root=doc.createElement('main'),paths=[];let resolve;
 const ui=mountSplitSharedReview({root,get:async p=>{paths.push(p);if(p.includes('customers/search'))return envelope([c]);if(p.endsWith('/customers/c1'))return new Promise(r=>resolve=r);return envelope(rows);}});
 await ui.search('Alex');const pending=ui.selectCustomer('c1');ui.clear();resolve(envelope(c));await pending;
 assert.equal(paths.length,2);assert.ok(selects(root).every(x=>x.disabled));
});
test('destroyed overlay cannot start dependent fulfillment read',async()=>{
 let resolve;const {ui,root,paths}=setup({detailGet:()=>new Promise(r=>resolve=r)});
 await ui.search('Alex');await ui.selectCustomer('c1');const pending=ui.selectOrder('0012');const count=paths.length;
 ui.destroy();resolve(envelope({saleId:'0012',customerId:'c1',...source,lines:[]}));await pending;
 assert.equal(paths.length,count);assert.equal(root.children.length,0);
});
test('withdrawn discovery cannot start dependent sale search',async()=>{
 const root=doc.createElement('main'),paths=[];let resolve;
 const ui=mountSplitSharedReview({root,get:async p=>{paths.push(p);if(p.includes('customers/search'))return envelope([c]);if(p.endsWith('/customers/c1'))return new Promise(r=>resolve=r);return envelope(rows);}});
 await ui.search('Alex');const pending=ui.discoverSuggestions();ui.clear();resolve(envelope(c));await pending;
 assert.equal(paths.length,2);assert.ok(selects(root).every(x=>x.disabled));
});
