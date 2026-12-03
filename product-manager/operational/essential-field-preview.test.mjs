import test from 'node:test';
import assert from 'node:assert/strict';
import {mountProductManager} from './mount.mjs';
import {createProductManagerReadConsumer} from '../rehearsal/core-alpha-consumer.mjs';

function fixture({variantId=null,categoryId='C1',description='',refComplete=true}={}){
 const nodes=new Map(),calls=[];let invalidate;
 function node(){return {children:[],style:{},value:'',checked:false,hidden:false,disabled:false,_text:'',attrs:{},append(x){this.children.push(x)},replaceChildren(){this.children=[];this._text=''},set textContent(v){this._text=String(v);this.children=[]},get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ')},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},focus(){},select(){}}}
 const root={ownerDocument:{createElement:node},innerHTML:'',replaceChildren(){this.innerHTML='';nodes.clear()},querySelector(s){if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)}};
 const n=id=>root.querySelector('#alpha'+id),target={productId:'P1',variantId,name:'Kit',active:true};let refs=[{id:'C1',name:'Original category'},{id:'C2',name:'New category',parentId:'C1'}];
 const ok=(data,complete=true)=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r1',complete,observedAt:'2026-12-03T00:00:00.000Z',data}});
 const get=async p=>{calls.push(p);if(p.includes('/catalog/lookup'))return ok({status:'EXACT_UNIQUE',complete:true,candidates:[target]});if(p.includes('/catalog/selection'))return ok({status:'VERIFIED_SELECTION',complete:true,candidates:[target]});if(p.includes('/products/'))return ok({...target,description,categoryId,sku:'0001',retail:{amount:'10',currency:'USD',basis:'test'}});if(p.endsWith('/categories'))return ok(refs,refComplete);throw Error('Unexpected read')};
 const mount=mountProductManager({root,get,onSessionInvalidated(fn){invalidate=fn;return()=>{}}});
 n('Query').value='0001';n('Namespace').value='SKU';n('Field').value='retail';
 const select=async()=>{await n('Exact').onclick();await n('Rows').children[0].children.find(c=>c.pmColumn===4).children[0].onclick()};
 const key=(input,key,ctrlKey=false)=>{const e={key,ctrlKey,isComposing:false,prevented:false,preventDefault(){this.prevented=true}};input.onkeydown(e);return e.prevented};
 const categories=async()=>{n('ReferenceKind').value='categories';await n('LoadReference').onclick()};
 return {root,n,calls,get,target,mount,select,key,categories,invalidate:()=>invalidate(),setRefs:v=>refs=v};
}
test('multiline description stages from empty original, Enter newline and Ctrl+Enter stage literal text',async()=>{
 const f=fixture();await f.select();f.n('Field').value='description';f.n('Field').onchange();
 const input=f.n('Description');assert.equal(input.hidden,false);assert.equal(f.n('Stage').disabled,false);input.value='Line 1\nLine 2 <literal>';
 assert.equal(f.key(input,'Enter'),false);assert.match(f.n('Shelf').textContent,/0 individual/);assert.equal(f.key(input,'Enter',true),true);
 assert.match(f.n('Review').textContent,/Shared effect not released/);assert.match(f.n('Shelf').textContent,/Line 1\nLine 2 <literal>/);assert.equal(f.calls.length,3);
 input.value='uncommitted';assert.equal(f.key(input,'Escape'),true);assert.equal(input.value,'Line 1\nLine 2 <literal>');f.n('Undo').onclick();assert.equal(input.value,'');f.mount.dispose();
});
test('inline multiline description uses same shelf, nonvariant candidate only and no inferred missing original',async()=>{
 const f=fixture({description:'Old'});await f.select();const cell=f.n('Rows').children[0].children.find(c=>c.pmColumn===12);cell.children.find(x=>x.textContent==='Edit').onclick();const input=cell.children[0];input.value='New\nLine';assert.equal(f.key(input,'Enter'),false);assert.equal(f.key(input,'Enter',true),true);assert.match(f.n('Shelf').textContent,/Old.*New\nLine/s);f.mount.dispose();
 for(const opts of [{variantId:'V1'},{description:null}]){const g=fixture(opts);await g.select();g.n('Field').value='description';g.n('Field').onchange();assert.equal(g.n('Stage').disabled,true);assert.equal(g.n('Rows').children[0].children.find(c=>c.pmColumn===12).children.length,0);g.mount.dispose();}
});
test('category picker stages exact current verified reference only and revalidates desired category',async()=>{
 const f=fixture();await f.select();await f.categories();const line=f.n('ReferenceResult').children[2];line.children[0].onclick();
 assert.match(f.n('Review').textContent,/categoryId: C1.*C2.*Shared effect not released/);assert.match(f.n('Shelf').textContent,/C1.*C2/);assert.equal(f.calls.length,4);assert.equal(f.n('Stage').disabled,true);
 await f.n('Revalidate').onclick();assert.match(f.n('Review').textContent,/REVALIDATED PREVIEW/);assert.equal(f.calls.length,7);
 f.setRefs([{id:'C1',name:'Original category'}]);await f.n('RevalidateShelf').onclick();assert.equal(f.n('Rows').children.length,0);assert.match(f.n('Status').textContent,/revision changed/i);f.mount.dispose();
});
test('partial references, arbitrary category IDs, null original and stale category callbacks cannot stage',async()=>{
 const g=fixture({refComplete:false});await g.select();await g.categories();assert.equal(g.n('ReferenceResult').children[2].children.length,0);g.mount.dispose();
 const h=fixture({categoryId:null});await h.select();await h.categories();assert.equal(h.n('ReferenceResult').children[2].children.length,0);h.mount.dispose();
 const f=fixture();const c=createProductManagerReadConsumer({get:f.get});await c.lookup({kind:'exact',namespace:'SKU',value:'0001'});await c.select(f.target);assert.throws(()=>c.stage('categoryId','C2'),/CATEGORY_REFERENCE_REQUIRED/);await c.references('categories');assert.throws(()=>c.stage('categoryId','arbitrary'),/CATEGORY_REFERENCE_REQUIRED/);assert.throws(()=>c.stage('description','bad\0text'),/INVALID_DESCRIPTION/);
 await f.select();await f.categories();const old=f.n('ReferenceResult').children[2].children[0];await f.select();old.onclick();assert.match(f.n('Shelf').textContent,/0 individual/);f.invalidate();old.onclick();assert.equal(f.root.innerHTML,'');
});
