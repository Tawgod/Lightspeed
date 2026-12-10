import test from 'node:test';
import assert from 'node:assert/strict';
import {connectOrdersSelection} from './native-tool-connections.mjs';

test('orders accepts a bounded name-search page while exact lookups keep their smaller limit', async () => {
  const ids=['orders-app','customerSearch','alphaFindCustomer','customerResults','selectedCustomer','customerProfile','customerSummary','newProductSearch','alphaFindProduct','alphaLookupKind','newProductResults','selectedProduct','alphaProductDetailResult','hc-order-new-product','hc-order-create-product','alphaClearOrder'];
  class Element {
    constructor(){this.value='';this.children=[];this.textContent='';this.disabled=false;this.hidden=false;}
    replaceChildren(...v){this.children=[...v]}
    append(v){this.children.push(v)}
    addEventListener(){}
    click(){return this.onclick?.()}
  }
  const els=Object.fromEntries(ids.map(id=>[id,new Element()]));
  const listeners=new Map();
  const original={document:globalThis.document,window:globalThis.window,Option:globalThis.Option};
  globalThis.document={getElementById:id=>els[id],createElement:()=>new Element()};
  globalThis.window={addEventListener:(name,fn)=>listeners.set(name,fn)};
  globalThis.Option=class {constructor(text,value){this.text=text;this.value=value}};
  const candidates=Array.from({length:9},(_,i)=>({productId:'P'+i,variantId:null,name:'Model '+i}));
  const requests=[];
  const session={tool:'orders',onSessionInvalidated:()=>{},get:async url=>{requests.push(url);return {status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'hc-live-catalog-2026-10-v1',complete:false,data:{candidates}}}}};
  try {
    connectOrdersSelection();
    listeners.get('hc:tool-session-ready')({detail:session});
    els.alphaLookupKind.value='NAME';els.newProductSearch.value='model';
    await els.alphaFindProduct.click();
    assert.equal(els.newProductResults.children.length,9);
    assert.match(els.newProductResults.textContent,/Select the exact item/);
    assert.match(requests[0],/catalog\/search\?.*limit=100/);
    els.alphaLookupKind.value='SKU';els.newProductSearch.value='00001';
    await els.alphaFindProduct.click();
    assert.equal(els.newProductResults.children.length,0);
    assert.equal(els.newProductResults.textContent,'Catalog lookup unavailable.');
  } finally {Object.assign(globalThis,original)}
});
