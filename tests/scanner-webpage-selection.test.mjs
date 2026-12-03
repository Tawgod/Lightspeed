import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestWebpageSelection,previewWebpageTemplate,WEB_TEMPLATE_VERSION} from '../extension/product-scanner/webpage-template.mjs';
class Node {
 constructor(localName,{classes=[],id='',value='',unsafe=false,children=[]}={}){this.localName=localName;this.classList=classes;this.id=id;this.value=value;this.unsafe=unsafe;this.children=[];for(const c of children)this.add(c);}
 add(c){c.parentElement=this;this.children.push(c);return c;}
 get textContent(){return this.value+this.children.map(c=>c.textContent).join('');}
 contains(n){return this===n||this.children.some(c=>c.contains(n));}
 matches(s){if(s.includes('[contenteditable]'))return this.unsafe;const [tag,cls]=s.split('.');return s.startsWith('#')?this.id===s.slice(1):cls?(!tag||this.localName===tag)&&this.classList.includes(cls):this.localName===tag;}
 closest(s){for(let n=this;n;n=n.parentElement)if(n.matches(s))return n;return null;}
 querySelectorAll(s){return this.children.flatMap(c=>[...(c.matches(s)?[c]:[]),...c.querySelectorAll(s)]);}
 querySelector(s){return this.querySelectorAll(s)[0]??null;}
}
function page(){const sku1=new Node('span',{classes:['sku'],value:' 0001 '}),sku2=new Node('span',{classes:['sku'],value:'0002'});const row1=new Node('div',{classes:['item'],children:[sku1,new Node('span',{classes:['qty'],value:'02'})]}),row2=new Node('div',{classes:['item'],children:[sku2,new Node('span',{classes:['qty'],value:'3'})]});const root=new Node('main',{children:[row1,row2]});return {root,row1,row2,sku1,sku2};}
test('click teaching suggests a repeated-row selector and exact literal field; approved template still previews all rows',()=>{
 const p=page();const row=suggestWebpageSelection({root:p.root,selected:p.row1,mode:'row'});assert.deepEqual(row,{status:'SUGGESTED',mode:'row',selector:'.item',rowCount:2,requiresReview:true});
 const field=suggestWebpageSelection({root:p.root,selected:p.sku1,rowSelector:row.selector});assert.deepEqual(field,{status:'SUGGESTED',mode:'field',selector:'.sku',value:' 0001 ',rowCount:2,requiresReview:true});
 const t={version:WEB_TEMPLATE_VERSION,name:'Fixture',documentType:'ORDER_CONFIRMATION',hostname:'supplier.invalid',pathPrefix:'/orders',rowSelector:row.selector,fields:{supplierSku:field.selector}};
 const result=previewWebpageTemplate({template:t,root:p.root,source:{protocol:'https:',hostname:'supplier.invalid',pathname:'/orders/100'}});assert.deepEqual(result.lines.map(x=>x.values.supplierSku),[' 0001 ','0002']);assert.equal(result.requiresReview,true);
});
test('teaching rejects ambiguous or missing fields on another row; it does not silently choose a duplicate',()=>{
 const p=page();p.row2.add(new Node('span',{classes:['sku'],value:'9999'}));assert.equal(suggestWebpageSelection({root:p.root,selected:p.sku1,rowSelector:'.item'}).status,'UNRESOLVED');
 const q=page();q.sku2.classList=['different'];assert.equal(suggestWebpageSelection({root:q.root,selected:q.sku1,rowSelector:'.item'}).status,'UNRESOLVED');
});
test('teaching rejects outside, hidden/editable ancestor or descendant, and unsupported selectors',()=>{
 const p=page();const outside=new Node('span',{classes:['sku'],value:'secret'});assert.equal(suggestWebpageSelection({root:p.root,selected:outside,rowSelector:'.item'}).status,'UNRESOLVED');
 p.row1.unsafe=true;assert.equal(suggestWebpageSelection({root:p.root,selected:p.sku1,rowSelector:'.item'}).status,'UNRESOLVED');p.row1.unsafe=false;p.sku1.add(new Node('i',{unsafe:true,value:'secret'}));assert.equal(suggestWebpageSelection({root:p.root,selected:p.sku1,rowSelector:'.item'}).status,'UNRESOLVED');
 assert.equal(suggestWebpageSelection({root:p.root,selected:p.sku2,rowSelector:'div:has(input)'}).status,'UNRESOLVED');
});
test('row teaching rejects nested repeated row and fields with overlapping owning rows',()=>{
 const p=page();const nested=p.row1.add(new Node('div',{classes:['item'],children:[new Node('span',{classes:['sku'],value:'0003'})]}));
 assert.equal(suggestWebpageSelection({root:p.root,selected:p.row1,mode:'row'}).status,'UNRESOLVED');assert.equal(suggestWebpageSelection({root:p.root,selected:nested.children[0],rowSelector:'.item'}).status,'UNRESOLVED');
});
test('single product teaching can use exact id but never invent an invalid CSS selector',()=>{
 const a=new Node('span',{id:'sku-code',value:'000123'}),b=new Node('span',{id:'other',value:'other'}),root=new Node('main',{children:[a,b]});assert.equal(suggestWebpageSelection({root,selected:a}).selector,'#sku-code');
 a.id='bad:id';a.classList=['bad[class]'];assert.equal(suggestWebpageSelection({root,selected:a}).status,'UNRESOLVED');
});
