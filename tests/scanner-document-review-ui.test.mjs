import test from 'node:test';
import assert from 'node:assert/strict';
import {DOCUMENT_FIELDS,DOCUMENT_INTAKE_VERSION} from '../extension/product-scanner/document-intake.mjs';
class El {
 constructor(tag='div'){this.tag=tag;this.listeners=new Map();this.children=[];this.value='';this.textContent='';this.disabled=false;this.checked=false;this.files=[];}
 addEventListener(k,f){this.listeners.set(k,f);}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 set textContent(v){this._textContent=String(v);}
 get textContent(){return this._textContent;}
 setAttribute(k,v){this[k]=v;}
 setSelectionRange(){}
 fire(k){return this.listeners.get(k)?.({target:this});}
}
async function fixture(){
 const elements=new Map();
 const get=id=>{if(!elements.has(id))elements.set(id,new El());return elements.get(id)};
 const previous=globalThis.document;
 globalThis.document={getElementById:get,createElement:tag=>new El(tag)};
 try{
  get('delimiter').value='comma';get('template-name').value='Supplier template';
  await import('../extension/product-scanner/document-intake-ui.mjs?fixture='+ (++sequence));
  return {get,cleanup:()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}};
 }catch(e){if(previous===undefined)delete globalThis.document;else globalThis.document=previous;throw e;}
}
let sequence=0;
function inspect(get,source){
 get('source-text').value=source;get('source-text').fire('input');get('inspect').fire('click');get('document-type').value='INVOICE';get('document-type').fire('change');
}
function controls(get){const [summary,label,previous,next,range,table]=get('preview-output').children;return {summary,filter:label.children[0],previous,next,range,table};}
const source=Array.from({length:205},(_,i)=>String(i+1).padStart(4,'0')+','+(i===150||i===204?'oops':'2')).join('\n');
test('all spreadsheet rows are reviewable in pages, warning filter preserves exact row numbers and values',async()=>{
 const {get,cleanup}=await fixture();try{
  inspect(get,'Vendor SKU,Qty\n'+source);get('preview').fire('click');const c=controls(get);
  assert.equal(c.table.children.length,101);assert.equal(c.table.children[1].children[1].textContent,'0001');
  assert.equal(c.previous.disabled,true);assert.equal(c.next.disabled,false);assert.match(c.range.textContent,/1–100 of 205/);
  c.next.fire('click');assert.match(c.range.textContent,/101–200 of 205/);assert.equal(c.table.children[1].children[0].textContent,'102');
  c.next.fire('click');assert.match(c.range.textContent,/201–205 of 205/);assert.equal(c.table.children.length,6);assert.equal(c.next.disabled,true);
  c.filter.checked=true;c.filter.fire('change');assert.match(c.range.textContent,/1–2 of 2 warning rows/);assert.equal(c.table.children.length,3);assert.equal(c.table.children[1].children[0].textContent,'152');assert.equal(c.table.children[1].children[1].textContent,'0151');assert.equal(c.table.children[2].children[0].textContent,'206');
  c.filter.checked=false;c.filter.fire('change');assert.match(c.range.textContent,/1–100 of 205/);
  get('source-text').fire('input');c.next.fire('click');assert.equal(get('preview-output').children.length,0);
 }finally{cleanup();}
});
test('warning filter has a safe empty state and stale pagination cannot redraw after mapping change',async()=>{
 const {get,cleanup}=await fixture();try{
  inspect(get,'Vendor SKU,Qty\n0001,2');get('preview').fire('click');const c=controls(get);
  c.filter.checked=true;c.filter.fire('change');assert.equal(c.range.textContent,'No warning rows to display.');assert.equal(c.table.children.length,1);assert.equal(c.previous.disabled,true);assert.equal(c.next.disabled,true);
  const idx=DOCUMENT_FIELDS.indexOf('quantity'),select=get('column-map').children[idx].children[0];select.value='';select.fire('change');c.filter.checked=false;c.filter.fire('change');assert.equal(get('preview-output').children.length,0);
 }finally{cleanup();}
});
test('pending template/file reads cannot replace later manual choices or inspect',async()=>{
 const {get,cleanup}=await fixture();try{
  inspect(get,'Vendor SKU,Qty\n0001,2');let release;const t={version:DOCUMENT_INTAKE_VERSION,name:'Stale template',documentType:'INVOICE',sourceType:'CSV',headers:['Vendor SKU','Qty'],columns:{supplierSku:0,quantity:1}};
  get('template-import').files=[{size:10,text:()=>new Promise(r=>release=r)}];const pending=get('template-import').fire('change');
  get('template-name').value='Newer choice';get('template-name').fire('input');release(JSON.stringify(t));await pending;assert.equal(get('template-name').value,'Newer choice');
  get('document-file').files=[{name:'old.csv',size:10,text:()=>new Promise(r=>release=r)}];const pendingFile=get('document-file').fire('change');
  get('source-text').value='Vendor SKU,Qty\n0002,3';get('inspect').fire('click');release('Vendor SKU,Qty\n0009,99');await pendingFile;assert.equal(get('source-text').value,'Vendor SKU,Qty\n0002,3');
 }finally{cleanup();}
});
