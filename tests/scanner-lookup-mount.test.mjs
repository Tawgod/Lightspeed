import test from 'node:test';
import assert from 'node:assert/strict';
import {mountScannerLookup} from '../extension/product-scanner/scanner-lookup-ui.mjs';
class El {
 constructor(){this.listeners=new Map();this.children=[];this.value='';this.disabled=false;this.textContent='';this.type='button';}
 addEventListener(k,f){this.listeners.set(k,f);}
 removeEventListener(k,f){if(this.listeners.get(k)===f)this.listeners.delete(k);}
 replaceChildren(){this.children=[];}
 append(x){this.children.push(x);}
 focus(){this.focused=true;}
 select(){this.selected=true;}
 querySelector(){return this.button;}
 fire(k,e={}){return this.listeners.get(k)?.({preventDefault(){},...e});}
}
function mountRoot({element=true,typed=true}={}){
 const ids=['identifier-lookup','scan-identifier','lookup-status','lookup-results','lookup-mode','scan-search-mode',...(typed?['scan-kind']:[])];
 const els=Object.fromEntries(ids.map(k=>[k,new El()]));
 els['identifier-lookup'].button=new El();els['scan-search-mode'].value='identifier';
 const doc={createElement:()=>new El(),querySelector:s=>els[s.slice(1)]??null};
 const root=element?{ownerDocument:doc,querySelector:doc.querySelector}:doc;
 return {root,els,form:els['identifier-lookup'],input:els['scan-identifier'],kind:els['scan-kind'],mode:els['scan-search-mode'],results:els['lookup-results'],status:els['lookup-status']};
}
const a={productId:'p1',variantId:null,name:'Kit',active:true},b={productId:'p1',variantId:'blue',name:'Blue',active:true};
const env=(status,candidates,complete=true)=>({version:'hc.alpha.read/1',readOnly:true,revision:'r1',complete,observedAt:'2026-12-03T00:00:00.000Z',data:{status,candidates,complete}});
function operations(calls){return {request:async(op,q)=>{calls.push([op,q]);if(op==='catalog.lookup')return env('EXACT_UNIQUE',[a]);if(op==='catalog.selection')return env('VERIFIED_SELECTION',[q.variantId?b:a]);if(op==='catalog.name')return env('CANDIDATES',[b]);return {...env('VERIFIED_SELECTION',[],false),data:{productId:'p1',variantId:null,name:'Kit',retail:{amount:'0.00',currency:'USD',basis:'EXCLUDING_TAX'}}};}};}
test('element mount preserves literal typed identifier and read-only partial detail',async()=>{
 const m=mountRoot(),calls=[];const dispose=mountScannerLookup(m.root,operations(calls));
 assert.equal(m.kind.disabled,false);m.kind.value='CUSTOM';m.input.value=' 000123 ';await m.form.button.fire('click');
 assert.deepEqual(calls,[['catalog.lookup',{value:' 000123 ',kind:'CUSTOM'}],['catalog.selection',{productId:'p1',variantId:''}]]);
 assert.equal(m.results.children[0].textContent,'Kit — p1');assert.ok(m.input.focused&&m.input.selected);
 await m.results.children[1].fire('click');const panel=m.results.children[2];assert.match(panel.children[0].textContent,/Incomplete.*read only/);assert.equal(panel.children[2].textContent,'retail: USD 0.00 (EXCLUDING_TAX)');
 dispose();assert.equal(m.kind.disabled,true);assert.equal(m.input.disabled,true);assert.equal(m.results.children.length,0);assert.equal(m.status.textContent,'Lookup disabled.');
});
test('name and ranked searches never carry stale identifier kind; mode change invalidates results',async()=>{
 const m=mountRoot(),calls=[];const dispose=mountScannerLookup(m.root,operations(calls));
 m.kind.value='SUPPLIER_SKU';m.mode.value='name';await m.mode.fire('change');assert.equal(m.kind.disabled,true);m.input.value='Blue';await m.form.fire('submit');
 assert.deepEqual(calls[0],['catalog.name',{q:'Blue',limit:100}]);const old=m.results.children[0];
 m.mode.value='ranked';await m.mode.fire('change');await old.fire('click');assert.equal(calls.length,1);await m.form.fire('submit');
 assert.deepEqual(calls[1],['catalog.name',{q:'Blue',limit:100,matchFields:'name,description,supplierDescription,brand,manufacturer,identifier'}]);
 await m.results.children[0].fire('click');assert.deepEqual(calls[2],['catalog.selection',{productId:'p1',variantId:'blue'}]);
 m.mode.value='identifier';await m.mode.fire('change');assert.equal(m.kind.disabled,false);m.kind.value='';await m.kind.fire('change');await m.form.fire('submit');assert.deepEqual(calls[3],['catalog.lookup',{value:'Blue'}]);dispose();
});
test('changing identifier kind or disposing invalidates in-flight requests and stale events',async()=>{
 const m=mountRoot(),calls=[];let release;const dispose=mountScannerLookup(m.root,{request:(op,q)=>{calls.push([op,q]);return new Promise(r=>release=r);}});
 m.input.value='0001';m.kind.value='UPC';const pending=m.form.fire('submit');m.kind.value='EAN';await m.kind.fire('change');release(env('EXACT_UNIQUE',[a]));await pending;assert.equal(calls.length,1);assert.equal(m.results.children.length,0);
 const submit=m.form.listeners.get('submit');const next=m.form.fire('submit');dispose();release(env('EXACT_UNIQUE',[a]));await next;await submit({preventDefault(){}});dispose();assert.equal(calls.length,2);assert.equal(m.status.textContent,'Lookup disabled.');
});
test('document mount remains compatible with existing fixture and no kind control',async()=>{
 const m=mountRoot({element:false,typed:false}),calls=[];const dispose=mountScannerLookup(m.root,operations(calls));m.input.value='0001';await m.form.fire('submit');assert.deepEqual(calls[0],['catalog.lookup',{value:'0001'}]);dispose();
 assert.equal(mountScannerLookup(null,operations([])),null);
 const n=mountRoot();const old=mountScannerLookup(n.root,{fixture:true,resolve:()=>({complete:true,status:'NO_MATCH',candidates:[],scope:{tenant:'test',environment:'test',location:'outlet',sourceRef:'fixture',revision:'1'}}),verifySelection:()=>{throw Error('not called')}});assert.equal(n.kind.disabled,true);assert.equal(n.mode.disabled,true);old();
});
