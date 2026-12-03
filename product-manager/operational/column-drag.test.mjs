import test from 'node:test';
import assert from 'node:assert/strict';
import {bindCoreAlphaView} from '../rehearsal/core-alpha-view.mjs';
import {createWorkspace} from './workspace.mjs';

// Focused simulated-DOM coverage of owner view and workspace, not a Chromium
// or provider acceptance test. The consumer returns fictional read data only.
const labels=['Product','Product ID','Variant','Active','Selection','Primary SKU','Retail','Wholesale','Category ID','Brand ID','Identifiers','Detail evidence','Description','Tag IDs','Supplier links'];
const defaultOrder=()=>labels.map((_,i)=>i);
function fixture({operational=true}={}){
 const nodes=new Map();
 function node(){return {children:[],style:{},value:'',checked:false,hidden:false,disabled:false,_text:'',append(x){this.children.push(x)},replaceChildren(){this.children=[];this._text=''},set textContent(v){this._text=String(v);this.children=[]},get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ')},setAttribute(){}}}
 const head=node();for(const l of labels){const c=node();c.textContent=l;head.append(c)}
 nodes.set('thead tr',head);
 const root={ownerDocument:{createElement:node},querySelector(s){if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)}};
 const n=id=>root.querySelector('#alpha'+id),t={productId:'000P',variantId:'V1',name:'Test item',active:true};let lookups=0,selects=0;
 const detail={...t,complete:true,revision:'r1',observedAt:'2026-12-03T00:00:00.000Z',sku:'00007',retail:{currency:'USD',basis:'test',amount:'10.00'}};
 const w=operational?createWorkspace():null;
 const consumer={clear(){},lookup:async()=>{lookups++;return {status:'EXACT_UNIQUE',complete:true,revision:'r1',candidates:[t]}},select:async()=>{selects++;return detail}};
 const view=bindCoreAlphaView(root,consumer,{extended:operational,workspace:w});n('Namespace').value='SKU';n('Query').value='00007';n('Field').value='retail';
 function cell(i){return head.children.find(c=>c.pmColumn===i)}
 function ev(){return {prevented:false,preventDefault(){this.prevented=true},dataTransfer:{setData(){},effectAllowed:'',dropEffect:''}}}
 function drag(a,b){const start=ev(),over=ev(),drop=ev();cell(a).ondragstart(start);cell(b).ondragover(over);cell(b).ondrop(drop);cell(a).ondragend();return {start,over,drop}}
 return {root,head,n,w,cell,ev,drag,view,counts:()=>[lookups,selects],order:()=>head.children.map(c=>c.pmColumn),rowOrder:()=>n('Rows').children[0]?.children.map(c=>c.pmColumn)};
}
test('forward and backward header drag preserves grid order and verified canonical selection without extra reads',async()=>{
 const f=fixture();await f.n('Exact').onclick();await f.n('Rows').children[0].children[4].children[0].onclick();
 const d=f.drag(1,6);assert.equal(d.over.prevented,true);assert.equal(d.drop.prevented,true);
 assert.deepEqual(f.order().slice(0,7),[0,2,3,4,5,6,1]);assert.deepEqual(f.rowOrder(),f.order());
 assert.equal(f.n('Rows').children[0].children.find(c=>c.pmColumn===1).textContent,'000P');
 f.drag(1,2);assert.deepEqual(f.order().slice(0,4),[0,1,2,3]);assert.deepEqual(f.counts(),[1,1]);f.view.dispose();
});
test('fixed headers, foreign and same-column drops cannot rearrange columns',()=>{
 const f=fixture(),before=f.order();assert.equal(f.cell(0).draggable,false);assert.equal(f.cell(4).draggable,false);
 const e=f.ev();f.cell(6).ondrop(e);assert.equal(e.prevented,false);
 f.drag(0,6);f.drag(4,2);f.drag(1,1);assert.deepEqual(f.order(),before);f.view.dispose();
});
test('switching layouts cancels drag and preserves independent profile orders',()=>{
 const f=fixture();f.cell(1).ondragstart(f.ev());f.n('Layout').value='1';f.n('Layout').onchange();f.cell(6).ondrop(f.ev());assert.deepEqual(f.order(),defaultOrder());
 f.drag(1,6);const changed=f.order();f.n('Layout').value='0';f.n('Layout').onchange();assert.deepEqual(f.order(),defaultOrder());
 f.n('Layout').value='1';f.n('Layout').onchange();assert.deepEqual(f.order(),changed);f.n('ResetLayout').onclick();assert.deepEqual(f.order(),defaultOrder());f.view.dispose();
});
test('hidden headers and stale handlers after clear or dispose cannot rearrange columns',()=>{
 const f=fixture(),cb=f.n('Columns').children[0].children[0];cb.checked=false;cb.onchange();const before=f.order();
 f.drag(1,6);assert.deepEqual(f.order(),before);cb.checked=true;cb.onchange();
 f.cell(1).ondragstart(f.ev());f.n('Clear').onclick();f.cell(6).ondrop(f.ev());assert.deepEqual(f.order(),before);
 f.cell(1).ondragstart(f.ev());const old=f.cell(6).ondrop;f.view.dispose();old(f.ev());assert.deepEqual(f.order(),before);assert.equal(f.cell(6).ondrop,null);
});
test('keyboard-accessible arrow controls and existing column width and visibility still work',()=>{
 const f=fixture(),controls=f.n('Columns').children[0].children;controls[3].onclick();assert.deepEqual(f.order().slice(0,3),[0,2,1]);
 controls[4].value='120';controls[4].onchange();assert.equal(f.cell(1).style.width,'120px');
 f.drag(1,6);assert.equal(f.cell(1).style.width,'120px');controls[0].checked=false;controls[0].onchange();assert.equal(f.cell(1).hidden,true);f.view.dispose();
});
test('separate mounts cannot drag into each other; invalid drag start cancels the earlier source',()=>{
 const a=fixture(),b=fixture();a.cell(1).ondragstart(a.ev());const foreign=b.ev();b.cell(6).ondrop(foreign);
 assert.equal(foreign.prevented,false);assert.deepEqual(b.order(),defaultOrder());
 a.cell(0).ondragstart(a.ev());a.cell(6).ondrop(a.ev());assert.deepEqual(a.order(),defaultOrder());a.view.dispose();b.view.dispose();
});
test('rehearsal without operational workspace has no drag handlers or additional read',async()=>{
 const f=fixture({operational:false});assert.equal(f.head.children[1].ondragstart,undefined);
 await f.n('Exact').onclick();assert.equal(f.n('Rows').children.length,1);assert.deepEqual(f.counts(),[1,0]);f.view.dispose();
});
