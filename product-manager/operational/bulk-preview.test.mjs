import test from 'node:test';
import assert from 'node:assert/strict';
import {mountProductManager} from './mount.mjs';
import {createProductManagerReadConsumer} from '../rehearsal/core-alpha-consumer.mjs';
import {createWorkspace} from './workspace.mjs';

function fixture({count=3,partial=-1,denied=-1,mixed=-1}={}){
 const nodes=new Map(),calls=[];let invalidate;
 function node(){return {children:[],style:{},value:'',checked:false,hidden:false,disabled:false,_text:'',append(x){this.children.push(x)},replaceChildren(){this.children=[];this._text=''},set textContent(v){this._text=String(v);this.children=[]},get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ')},setAttribute(){}}}
 const root={ownerDocument:{createElement:node},innerHTML:'',replaceChildren(){this.innerHTML='';nodes.clear()},querySelector(s){if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)}};
 const n=id=>root.querySelector('#alpha'+id),targets=Array.from({length:count},(_,i)=>({productId:'P'+Math.floor(i/2),variantId:'V'+i,name:'Item '+i,active:true}));
 const amounts=targets.map((_,i)=>i===1?'12.50':'10.00'),money=(amount,i)=>({currency:'USD',basis:i===mixed?'different':'test',amount});
 const ok=(data,complete=true)=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r1',complete,observedAt:'2026-12-03T00:00:00.000Z',data}});
 const get=async path=>{calls.push(path);if(path.includes('/catalog/search'))return ok({status:'CANDIDATES',complete:true,candidates:targets});const i=Number(new URLSearchParams(path.split('?')[1]).get('variantId').slice(1));if(path.includes('/catalog/selection'))return ok({status:'VERIFIED_SELECTION',complete:true,candidates:[targets[i]]});if(path.includes('/products/')){if(i===denied)return {status:403};return ok({...targets[i],sku:'00001',retail:money(amounts[i],i),wholesale:money('5.00',i),supplierLinks:[{supplierId:'S'+i,supplierCode:'0003',cost:money('5.00',i)}]},i!==partial);}throw Error('unexpected path')};
 const mount=mountProductManager({root,get,onSessionInvalidated(fn){invalidate=fn;return()=>{}},buildLabelPrintRequest:()=>({})});
 n('Query').value='Item';n('Namespace').value='SKU';n('Field').value='retail';
 const row=i=>n('Rows').children[i],selection=i=>row(i).children.find(c=>c.pmColumn===4);
 const check=i=>{const cb=selection(i).children[1];cb.checked=true;cb.onchange()};
 const lookup=async()=>{await n('Name').onclick();n('BulkField').value='retail';n('BulkValue').value='12.50';};
 return {root,n,targets,calls,get,amounts,mount,check,lookup,select:i=>selection(i).children[0].onclick(),invalidate:()=>invalidate()};
}
test('bulk review explicitly checks canonical variants, preserves unchanged rows and saved prices without writes',async()=>{
 const f=fixture();await f.lookup();f.check(0);f.check(1);assert.match(f.n('BulkCount').textContent,/2 checked/);await f.n('BulkPrepare').onclick();
 assert.match(f.n('BulkReview').textContent,/2 reviewed products.*1 proposed change.*1 unchanged/);assert.match(f.n('BulkReview').textContent,/P0\/V0.*10\.00.*12\.50.*P0\/V1.*12\.50.*unchanged/);assert.equal(f.calls.length,5);assert.equal(f.n('BulkPrepare').disabled,true);assert.equal(f.n('PrepareLabels').disabled,true);assert.match(f.n('Shelf').textContent,/0 individual preview/);
 await f.n('BulkRecheck').onclick();assert.match(f.n('BulkStatus').textContent,/revalidated/);assert.equal(f.calls.length,9);f.n('BulkDiscard').onclick();assert.equal(f.n('BulkReview').textContent,'');assert.equal(f.n('BulkPrepare').disabled,false);f.mount.dispose();
});
test('checked rows hidden by filtering remain explicit, select visible is bounded and not automatic',async()=>{
 const f=fixture();await f.lookup();f.check(0);f.n('Filter').value='Item 1';f.n('Filter').oninput();f.n('BulkVisible').onclick();assert.match(f.n('BulkCount').textContent,/2 checked/);await f.n('BulkPrepare').onclick();assert.match(f.n('BulkReview').textContent,/Item 0.*Item 1/);assert.doesNotMatch(f.n('BulkReview').textContent,/Item 2/);f.mount.dispose();
 const big=fixture({count:21});await big.lookup();big.n('BulkVisible').onclick();assert.match(big.n('BulkCount').textContent,/0 checked/);assert.match(big.n('BulkStatus').textContent,/Maximum 20/);assert.equal(big.calls.length,1);big.mount.dispose();
});
test('bulk preview cannot mix with individual staging or print preparation',async()=>{
 const f=fixture();await f.lookup();f.check(0);await f.select(0);f.n('Amount').value='11';f.n('Stage').onclick();assert.equal(f.n('BulkPrepare').disabled,true);await f.n('BulkPrepare').onclick();assert.match(f.n('Shelf').textContent,/1 individual preview/);f.n('Undo').onclick();assert.equal(f.n('BulkPrepare').disabled,false);await f.n('BulkPrepare').onclick();await f.select(0);assert.equal(f.n('Stage').disabled,true);assert.equal(f.n('PrepareLabels').disabled,true);f.n('BulkDiscard').onclick();assert.equal(f.n('Stage').disabled,false);assert.equal(f.n('PrepareLabels').disabled,false);f.mount.dispose();
 const w=createWorkspace({buildLabelPrintRequest:()=>({})});w.setBulk({status:'BULK_PREVIEW_ONLY',executionEnabled:false,field:'retail',revision:'r1',items:[{status:'UNCHANGED',executionEnabled:false,field:'retail',revision:'r1'}]});assert.throws(()=>w.previewCreation({name:'Test',sku:'01',retail:''}),/Discard/);assert.throws(()=>w.prepareLabels({},{}),/Remove staged/);w.clear();assert.equal(w.bulk(),null);
});
test('denial, incomplete or mixed basis or changed original clears whole review',async()=>{
 for(const options of [{partial:1},{denied:1},{mixed:1}]){const f=fixture(options);await f.lookup();f.check(0);f.check(1);await f.n('BulkPrepare').onclick();assert.equal(f.n('BulkReview').textContent,'');assert.match(f.n('BulkCount').textContent,/0 checked/);assert.equal(f.n('Rows').children.length,0);f.mount.dispose();}
 const f=fixture();await f.lookup();f.check(0);f.check(1);await f.n('BulkPrepare').onclick();f.amounts[1]='13';await f.n('BulkRecheck').onclick();assert.equal(f.n('BulkReview').textContent,'');assert.match(f.n('BulkStatus').textContent,/revision changed/i);f.mount.dispose();
});
test('explicit invalid/duplicate target and withdrawal fail closed without writes',async()=>{
 const f=fixture(),consumer=createProductManagerReadConsumer({get:f.get});await consumer.lookup({kind:'name',value:'Item'});
 const t=f.targets[0];await assert.rejects(()=>consumer.previewBulk({targets:[t,t],field:'retail',value:'11'}),/EXPLICIT_CANDIDATE_REQUIRED/);await assert.rejects(()=>consumer.previewBulk({targets:[t],field:'sku',value:'11'}),/INVALID_BULK_PREVIEW/);assert.equal(f.calls.length,1);
 await f.lookup();f.check(0);const pending=f.n('BulkPrepare').onclick();f.invalidate();await pending;assert.equal(f.root.innerHTML,'');f.mount.dispose();
});
