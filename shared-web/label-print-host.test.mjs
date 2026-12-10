import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {connectOperationalReadPage} from './native-operational-reads.mjs';

test('PO print sends exact selections to host and never sends price or customer data',async()=>{
 class E {constructor(){this.value='';this.disabled=false;this.children=[];this.cells=[];this.textContent='';this.listeners={}}
  append(x){this.children.push(x)} replaceChildren(){this.children=[];this.cells=[]} insertRow(){const e=new E();this.children.push(e);return e} insertCell(){const e=new E();this.cells.push(e);this.children.push(e);return e}
  setAttribute(){} addEventListener(n,fn){this.listeners[n]=fn}}
 const map=new Map(),el=id=>{if(!map.has(id))map.set(id,new E());return map.get(id)};
 for(const [id,value] of [['sourceMode','po'],['sourceRef','PO1'],['startRow','3'],['startCol','2'],['templateSelect','Avery_5960'],['customText','Store']])el(id).value=value;
 const listeners={},popup={opener:{},location:{href:''},close(){this.closed=true}},calls=[];
 const document={getElementById:el,querySelector:()=>new E(),createElement:()=>new E()};
 const window={addEventListener:(n,f)=>listeners[n]=f,open:()=>popup};
 const URLStub=class extends URL {static createObjectURL(){return 'blob:label'} static revokeObjectURL(){}};
 const html=connectOperationalReadPage('labels.html',readFileSync(new URL('./public-mount-assets/labels.html',import.meta.url),'utf8'));
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 runInNewContext(scripts.at(-1)[1],{document,window,URL:URLStub,URLSearchParams,Blob,Option:class{},setTimeout:()=>{}});
 const envelope=data=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,data}});
 let invalidate;
 const session={tool:'receiving',onSessionInvalidated:f=>{invalidate=f},get:async path=>path.includes('/purchase-orders/PO1')?envelope({poId:'PO1',lines:[{lineId:'L1',productId:'P1',ordered:'2',received:'2'}]}):path.includes('/catalog/items?')?envelope([{productId:'P1',name:'Kit',sku:'0001'}]):envelope({items:[],next:null}),labels:{preparePdf:async req=>{calls.push(req);return new Blob(['%PDF'],{type:'application/pdf'})}}};
 listeners['hc:tool-session-ready']({detail:session});el('sourceRef').value='PO1';await el('loadSource').onclick();
 assert.equal(el('generateBtn').disabled,false);await el('generateBtn').onclick();
 assert.deepEqual(JSON.parse(JSON.stringify(calls[0])),{poId:'PO1',selections:[{lineId:'L1',productId:'P1',quantity:2}],templateId:'Avery_5960',startRow:3,startCol:2,customText:'Store'});
 assert.equal(popup.opener,null);assert.equal(popup.location.href,'blob:label');invalidate();assert.equal(el('generateBtn').disabled,true);
});
