import test from 'node:test';
import assert from 'node:assert/strict';
import {mountProductManager} from './mount.mjs';

function harness({variantId=null,complete=true,deny=false}={}){
 const nodes=new Map(),calls=[];let invalidate;
 function node(){return {children:[],style:{},value:'',checked:false,hidden:false,disabled:false,_text:'',attrs:{},append(x){this.children.push(x)},replaceChildren(){this.children=[];this._text=''},set textContent(v){this._text=String(v);this.children=[]},get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ')},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},focus(){this.focused=true},select(){this.selected=true}}}
 const root={ownerDocument:{createElement:node},innerHTML:'',replaceChildren(){this.innerHTML='';nodes.clear()},querySelector(s){if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)}};
 const n=id=>root.querySelector('#alpha'+id),target={productId:'000P',variantId,name:'Test item',active:true};
 const other={productId:'001P',variantId:null,name:'Other item',active:true};
 const now='2026-12-03T00:00:00.000Z',money=amount=>({currency:'USD',basis:'test',amount});
 const ok=(data,complete=true)=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r1',complete,observedAt:now,data}});
 const m=mountProductManager({root,get:async p=>{calls.push(p);if(p.includes('/catalog/lookup'))return ok({status:'AMBIGUOUS',complete:true,candidates:[target,other]});if(p.includes('/catalog/selection'))return ok({status:'VERIFIED_SELECTION',complete:true,candidates:[p.includes('001P')?other:target]});if(p.includes('/products/')){if(deny)return {status:403};return ok({...p.includes('001P')?other:target,sku:'000007',retail:money('10.00'),wholesale:money('5.00'),description:'Test description'},complete)}throw Error('Unexpected read')},onSessionInvalidated(fn){invalidate=fn;return()=>{}}});
 n('Namespace').value='SKU';n('Query').value='000007';n('Field').value='retail';
 const row=i=>n('Rows').children[i],cell=(i,j=0)=>row(j).children.find(c=>c.pmColumn===i);
 const edit=(i,j=0)=>{const c=cell(i,j);c.children.find(x=>x.textContent==='Edit').onclick();return c.children[0]};
 const key=(input,key,isComposing=false)=>{const e={key,isComposing,prevented:false,preventDefault(){this.prevented=true}};input.onkeydown(e);return e};
 const select=async(i=0)=>{await row(i).children.find(c=>c.pmColumn===4).children[0].onclick()};
 return {m,root,n,calls,row,cell,edit,key,select,invalidate:()=>invalidate(),lookup:()=>n('Exact').onclick()};
}
test('selected inline retail stages on Enter, preserves saved value and adds no provider calls',async()=>{
 const f=harness();await f.lookup();assert.equal(f.cell(6).children.length,0);await f.select();
 const input=f.edit(6);input.value='12.50';assert.equal(f.key(input,'Enter',true).prevented,false);assert.equal(f.key(input,'Enter').prevented,true);
 assert.match(f.cell(6).textContent,/10\.00.*Staged preview: USD 12\.50/);assert.match(f.n('Review').textContent,/PREVIEW ONLY.*10\.00.*12\.50/);
 assert.match(f.n('Shelf').textContent,/1 individual preview/);assert.equal(f.calls.length,3);f.m.dispose();
});
test('invalid edit remains in place and preserves prior valid review; Escape returns to staged value',async()=>{
 const f=harness();await f.lookup();await f.select();let input=f.edit(6);input.value='12.50';f.key(input,'Enter');input=f.edit(6);assert.equal(input.value,'12.50');
 input.value='invalid';f.key(input,'Enter');assert.equal(input.value,'invalid');assert.equal(input.attrs['aria-invalid'],'true');assert.match(f.n('Review').textContent,/12\.50/);
 assert.match(f.n('Shelf').textContent,/12\.50/);f.key(input,'Escape');assert.match(f.cell(6).textContent,/12\.50/);assert.equal(f.n('Amount').value,'12.50');f.n('Undo').onclick();
 assert.doesNotMatch(f.cell(6).textContent,/Staged preview/);assert.match(f.n('Shelf').textContent,/0 individual preview/);assert.equal(f.calls.length,3);f.m.dispose();
});
test('literal standalone SKU retains leading zeros and exact target, variant identity edit disabled',async()=>{
 const f=harness();await f.lookup();await f.select();const input=f.edit(5);input.value='0000009';f.key(input,'Enter');assert.match(f.n('Review').textContent,/000007.*0000009.*000P/);
 assert.match(f.cell(5).textContent,/000007.*0000009/);f.m.dispose();
 const g=harness({variantId:'V1'});await g.lookup();await g.select();assert.equal(g.cell(5).children.length,0);assert.equal(g.cell(0).children.length,0);assert.equal(g.cell(6).children[0].textContent,'Edit');g.m.dispose();
});
test('partial details cannot stage; selecting another row or rerendering invalidates old inline controls',async()=>{
 const p=harness({complete:false});await p.lookup();await p.select();assert.equal(p.cell(6).children.length,0);assert.equal(p.n('Stage').disabled,true);p.m.dispose();
 const f=harness();await f.lookup();await f.select();const input=f.edit(6);input.value='99';await f.select(1);f.key(input,'Enter');assert.match(f.n('Shelf').textContent,/0 individual preview/);
 const current=f.edit(6,1);current.value='22';f.n('Filter').oninput();f.key(current,'Enter');assert.match(f.n('Shelf').textContent,/0 individual preview/);
 const final=f.edit(6,1);f.invalidate();f.key(final,'Enter');assert.equal(f.root.innerHTML,'');assert.equal(f.calls.length,5);
});
test('shelf removal updates row markers, sidebar buttons and no execution',async()=>{
 const f=harness();await f.lookup();await f.select();const input=f.edit(7);input.value='6';f.key(input,'Enter');
 assert.match(f.cell(7).textContent,/Staged preview/);f.n('Shelf').children[1].children[1].onclick();assert.doesNotMatch(f.cell(7).textContent,/Staged preview/);
 assert.equal(f.n('Undo').disabled,true);assert.equal(f.calls.length,3);f.m.dispose();
});
