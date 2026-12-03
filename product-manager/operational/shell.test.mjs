import test from 'node:test';
import assert from 'node:assert/strict';
import {mountProductManagerShell,mountProductManager} from './mount.mjs';
function dom(){
 const nodes=new Map();
 function node(){return {children:[],value:'',disabled:false,_text:'',append(x){this.children.push(x)},prepend(x){this.children.unshift(x)},replaceChildren(){this.children=[];this._text=''},set textContent(v){this._text=String(v);this.children=[]},get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ')},setAttribute(){}}}
 const head=node();for(let i=0;i<15;i++)head.append({...node(),style:{}});
 const root={ownerDocument:{createElement:node},innerHTML:'',replaceChildren(){this.innerHTML='';nodes.clear()},querySelector(s){if(s==='thead tr')return head;if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)}};
 return {root,head,n:id=>root.querySelector('#alpha'+id)};
}
test('shell contains empty catalog and explicit disabled dependencies; layout and filters remain available',()=>{
 const {root,head,n}=dom();const m=mountProductManagerShell({root});
 assert.match(root.querySelector('.hc-pm').textContent,/No simulated or actual product records/);
 assert.equal(n('Rows').children.length,0);assert.match(n('Count').textContent,/Catalog not loaded/);
 for(const id of ['Query','Namespace','Exact','Name','Stage','Undo','EditPopup','LoadReference','CodeStage','CreatePreview','CreateDiscard','BulkPrepare','BulkRecheck','PrepareLabels','QueueLabel','RenderLabelBatch','RevalidateShelf'])assert.equal(n(id).disabled,true);
 assert.match(n('WriteStatus').textContent,/not connected/);assert.match(n('LabelPreview').textContent,/not connected/);assert.equal(n('Exact').onclick,null);
 n('LayoutName').value='Receiving';n('RenameLayout').onclick();assert.equal(n('Layout').children[0].textContent,'Receiving');const cb=n('Columns').children[0].children[0];cb.checked=false;cb.onchange();assert.equal(head.children[1].hidden,true);
 n('Filter').value='not a product';n('Filter').oninput();assert.equal(n('Rows').children.length,0);assert.equal(n('Count').textContent,'Catalog not loaded');
 n('Clear').onclick();assert.match(n('Status').textContent,/Not connected/);assert.equal(n('Rows').children.length,0);
 m.dispose();assert.equal(root.innerHTML,'');
});
test('shell refuses every connection, target, extra key and competing protected mount',()=>{
 const {root}=dom();let calls=0;const get=()=>{calls++;throw Error('should never run')};
 for(const opts of [{root,get},{root,reviewedReadTarget:{productId:'x',variantId:null}},{root,onSessionInvalidated:get},{root,renderLabelPdf:get},{root,buildLabelPrintRequest:get},{root,foo:true},null])assert.throws(()=>mountProductManagerShell(opts),/DATA_FREE_SHELL_REQUIRED/);
 assert.equal(calls,0);const s=mountProductManagerShell({root});assert.throws(()=>mountProductManagerShell({root}),/ALREADY_MOUNTED/);assert.throws(()=>mountProductManager({root,get,onSessionInvalidated:()=>()=>{}}),/ALREADY_MOUNTED/);s.dispose();assert.throws(()=>mountProductManager({root}),/PROTECTED_HOST_REQUIRED/);assert.equal(calls,0);
});
test('dispose and explicit remount do not retain layout or input, or automatically connect',()=>{
 const {root,n}=dom();let m=mountProductManagerShell({root});n('LayoutName').value='Temporary';n('RenameLayout').onclick();m.dispose();m=mountProductManagerShell({root});assert.equal(n('Layout').children[0].textContent,'Default');assert.equal(n('Query').disabled,true);assert.equal(n('Rows').children.length,0);m.dispose();
});
