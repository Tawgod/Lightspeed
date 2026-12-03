import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspace} from './workspace.mjs';
import {mountProductManager} from './mount.mjs';

const a={productId:'0001',variantId:null,name:'Alpha Kit',active:true};
const b={productId:'0002',variantId:'V1',name:'Beta Kit',active:false};
const c={productId:'0003',variantId:null,name:'Alpha Paint'};
const candidates=[a,b,c],detail={...a,complete:true,revision:'r1',sku:'000007',retail:{amount:'10.10'},wholesale:{amount:'0.00'},description:'',identifiers:[],tagIds:['T0'],supplierLinks:[{supplierId:'S01'}],categoryId:null};
const rule=(field,op,value='')=>({field,op,value});
const run=(rules,combine='and',d=detail)=>createWorkspace().filterCandidates(candidates,d,{rules,combine});
test('AND/OR uses explicit candidate fields with three-valued unknown logic',()=>{
 assert.deepEqual(run([rule('name','contains','alpha'),rule('active','equals','active')]),{matched:[a],unknownCount:1});
 assert.deepEqual(run([rule('name','contains','alpha'),rule('active','equals','inactive')],'or'),{matched:[a,b,c],unknownCount:0});
 assert.deepEqual(run([rule('name','contains','beta'),rule('active','equals','active')]),{matched:[],unknownCount:0});
});
test('detail-only filters preserve literal leading zeros, decimals, known empty versus unknown',()=>{
 assert.deepEqual(run([rule('sku','equals','000007')]),{matched:[a],unknownCount:2});
 assert.deepEqual(run([rule('sku','equals','7')]),{matched:[],unknownCount:2});
 assert.deepEqual(run([rule('retail','gt','10.09'),rule('wholesale','equals','0')]),{matched:[a],unknownCount:2});
 assert.deepEqual(run([rule('description','empty'),rule('identifiers','empty')]),{matched:[a],unknownCount:2});
 assert.deepEqual(run([rule('categoryId','empty')]),{matched:[],unknownCount:3});
 assert.deepEqual(run([rule('sku','notContains','999')]),{matched:[a],unknownCount:2});
 assert.deepEqual(run([rule('variantId','empty')]),{matched:[a,c],unknownCount:0});
 assert.deepEqual(run([rule('supplierIds','equals','S01')]),{matched:[a],unknownCount:2});
});
test('incomplete projection and different exact variant never supply detail filters',()=>{
 assert.deepEqual(run([rule('sku','notEmpty')],'and',{...detail,complete:false}),{matched:[],unknownCount:3});
 assert.deepEqual(run([rule('sku','equals','000007')],'and',{...detail,variantId:'OTHER'}),{matched:[],unknownCount:3});
 assert.throws(()=>run([rule('name','gt','12')]),/INVALID_GRID_FILTER/);assert.throws(()=>run([rule('retail','lt','bad')]),/INVALID_GRID_FILTER/);
});
function harness(){
 const nodes=new Map(),calls=[];function node(){return {children:[],style:{},value:'',checked:false,hidden:false,disabled:false,_text:'',append(x){this.children.push(x)},replaceChildren(){this.children=[];this._text=''},set textContent(v){this._text=String(v);this.children=[]},get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ')},setAttribute(){}}}
 const root={ownerDocument:{createElement:node},innerHTML:'',replaceChildren(){this.innerHTML='';nodes.clear()},querySelector(s){if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)}};
 const n=id=>root.querySelector('#alpha'+id),ok=(data,complete=true)=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r1',complete,observedAt:'2026-12-03T00:00:00.000Z',data}});
 const m=mountProductManager({root,get:async p=>{calls.push(p);if(p.includes('/catalog/search'))return ok({status:'CANDIDATES',complete:true,candidates});if(p.includes('/catalog/selection'))return ok({status:'VERIFIED_SELECTION',complete:true,candidates:[a]});if(p.includes('/products/'))return ok({...detail,retail:{amount:'10.10',currency:'USD',basis:'test'},wholesale:{amount:'0.00',currency:'USD',basis:'test'}});throw Error('unexpected read')},onSessionInvalidated:()=>()=>{}});
 n('Query').value='kit';n('Field').value='retail';
 function set(i,field,op,value){n('FilterField'+i).value=field;n('FilterOp'+i).value=op;n('FilterValue'+i).value=value;n('FilterValue'+i).oninput();}
 return {m,n,calls,set,lookup:()=>n('Name').onclick(),selection:i=>n('Rows').children[i].children.find(c=>c.pmColumn===4)};
}
test('operational filter UI keeps source count, exact selection and checked rows without provider calls',async()=>{
 const f=harness();await f.lookup();await f.selection(0).children[0].onclick();assert.equal(f.calls.length,3);
 f.set(1,'sku','equals','000007');assert.match(f.n('Count').textContent,/1 of 3/);assert.match(f.n('FilterStatus').textContent,/2 candidate/);assert.match(f.n('Rows').textContent,/0001/);
 f.set(2,'name','contains','Beta');assert.match(f.n('Count').textContent,/0 of 3/);f.n('FilterCombine').value='or';f.n('FilterCombine').onchange();assert.match(f.n('Count').textContent,/2 of 3/);
 f.n('FilterReset').onclick();assert.match(f.n('Count').textContent,/3 of 3/);const cb=f.selection(0).children[1];cb.checked=true;cb.onchange();f.n('CheckedOnly').checked=true;f.n('CheckedOnly').onchange();assert.match(f.n('Count').textContent,/1 of 3/);
 f.n('FilterReset').onclick();assert.match(f.n('Count').textContent,/3 of 3/);assert.equal(f.calls.length,3);f.m.dispose();
});
test('invalid advanced filter yields no misleading select-visible set and resets cleanly',async()=>{
 const f=harness();await f.lookup();f.set(1,'name','gt','5');assert.match(f.n('FilterStatus').textContent,/Invalid filter/);assert.equal(f.n('Rows').children.length,0);assert.equal(f.n('BulkVisible').disabled,true);
 f.n('FilterReset').onclick();assert.equal(f.n('Rows').children.length,3);assert.equal(f.calls.length,1);f.m.dispose();
});
