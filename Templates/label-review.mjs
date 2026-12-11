// Avery-owned review state; caller supplies the existing authorized shared
// session. No storage, provider transport, renderer or permission issuer.
import {buildLabelPrintRequest} from './label-print-request.mjs';
import {prepareAllocatedPoLabels} from './label-allocated-po.mjs';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const fail=m=>{throw new TypeError(m)};
const qty=x=>Number.isSafeInteger(x)&&x>=0&&x<=1000;
function data(r){
 const b=r?.body;
 if(r?.status!==200||b?.version!=='hc.alpha.read/1'||b.readOnly!==true||b.revision!=='hc-live-catalog-2026-10-v1'||b.error||!b.data)fail('Current authorized source unavailable');
 return b.data;
}
function price(x){
 // Original label price is tax-inclusive. Do not silently substitute the
 // modern catalog's tax-exclusive amount or invent a zero.
 if(typeof x!=='string'||!/^\d{1,18}(?:\.\d{1,8})?$/.test(x))fail('Retail including tax unavailable');
 const [whole,fraction='']=x.split('.');
 if(/[^0]/.test(fraction.slice(2)))fail('Retail requires approved cent rounding');
 return '$'+whole.replace(/^0+(?=\d)/,'')+'.'+fraction.padEnd(2,'0').slice(0,2);
}
function item(p){
 if(!id(p?.productId)||!text(p.name)||!text(p.sku)||p.sku==='UNKNOWN')fail('Exact product label fields unavailable');
 return {productId:p.productId,name:p.name,sku:p.sku,price:price(p.retailIncludingTax)};
}
export function createLabelReview({get,onSessionInvalidated}={}){
 if(typeof get!=='function'||typeof onSessionInvalidated!=='function')fail('Shared session required');
 let active=true,epoch=0,searchEpoch=0,rows=new Map(),candidates=new Map(),po=null,mode='products';
 const check=()=>{if(!active)fail('Shared session ended')};
 const fence=n=>{check();if(n!==epoch)fail('Selection changed')};
 const clear=()=>{epoch++;searchEpoch++;rows.clear();candidates.clear();po=null};
 const dispose=()=>{active=false;clear()};
 onSessionInvalidated(dispose);
 const snapshot=()=>({mode,poId:po?.poId??null,rows:[...rows.values()].map(x=>structuredClone(x)),candidates:[...candidates.values()].map(x=>({...x}))});
 function setMode(m){check();if(!['products','po'].includes(m))fail('Invalid mode');clear();mode=m;}
 async function search({kind='name',value}={}){
  check();if(mode!=='products'||!text(value)||!['name','SKU','CUSTOM','UPC','EAN','ISBN','ITF','JAN'].includes(kind))fail('Enter a product name or exact identifier');
  const n=epoch,s=++searchEpoch;candidates.clear();
  const path=kind==='name'?'/api/hc/v1/catalog/search?'+new URLSearchParams({q:value.trim(),limit:'100'}):'/api/hc/v1/catalog/lookup?'+new URLSearchParams({kind,value:value.trim()});
  const r=await get(path);fence(n);if(s!==searchEpoch)fail('Search changed');
  const d=data(r);if(!Array.isArray(d.candidates)||d.candidates.length>100)fail('Invalid search result');
  const next=new Map();
  for(const p of d.candidates){if(!id(p.productId)||!(p.variantId===null||p.variantId===p.productId)||!text(p.name)||next.has(p.productId))fail('Invalid candidate');next.set(p.productId,{productId:p.productId,variantId:p.variantId,name:p.name});}
  candidates=next;return snapshot();
 }
 async function addProducts(selections){
  check();if(mode!=='products'||!Array.isArray(selections)||!selections.length||selections.length>20)fail('Select up to 20 products');
  const requested=new Map();
  for(const s of selections){if(!id(s?.productId)||!(s.variantId===null||s.variantId===s.productId)||!qty(s.qty??1)||requested.has(s.productId)||rows.has(s.productId))fail('Invalid or duplicate product');requested.set(s.productId,{...s,qty:s.qty??1});}
  if(rows.size+requested.size>100)fail('Maximum 100 product rows');
  const n=epoch;const selected=[];
  // Explicit target verification, including when called from another tool.
  for(const s of requested.values()){
   const d=data(await get('/api/hc/v1/catalog/selection?'+new URLSearchParams({productId:s.productId,variantId:s.variantId??''})));fence(n);
   if(d.status!=='VERIFIED_SELECTION'||d.complete!==true||d.candidates?.length!==1||d.candidates[0].productId!==s.productId||d.candidates[0].variantId!==s.variantId)fail('Selection not verified');
   selected.push(s);
  }
  const d=data(await get('/api/hc/v1/catalog/items?'+new URLSearchParams({ids:[...requested.keys()].join(',')})));fence(n);
  if(!Array.isArray(d)||d.length!==requested.size)fail('Product details incomplete');
  const next=new Map();
  for(const p of d){const s=requested.get(p.productId);if(!s||next.has(p.productId)||rows.has(p.productId))fail('Selection changed');next.set(p.productId,{...item(p),variantId:s.variantId,qty:s.qty});}
  if(rows.size+next.size>100)fail('Maximum 100 product rows');
  for(const [key,value] of next)rows.set(key,value);
  return snapshot();
 }
 async function loadPo(poId){
  check();if(mode!=='po'||!id(poId))fail('Exact PO required');clear();const n=epoch;
  const p=data(await get('/api/hc/v1/purchase-orders/'+encodeURIComponent(poId)));fence(n);
  if(p.poId!==poId||!Array.isArray(p.lines)||p.lines.length>1000)fail('PO unavailable');
  const ids=[...new Set(p.lines.map(l=>l.productId))];if(!ids.every(id))fail('PO product identity unavailable');
  const products=new Map();
  for(let i=0;i<ids.length;i+=20){const chunk=ids.slice(i,i+20),d=data(await get('/api/hc/v1/catalog/items?'+new URLSearchParams({ids:chunk.join(',')})));fence(n);if(!Array.isArray(d)||d.some(x=>!chunk.includes(x.productId)||products.has(x.productId)))fail('Invalid PO product response');for(const x of d)products.set(x.productId,x);}
  const next=new Map();
  for(const l of p.lines){
   // A missing canonical line ID is display-only, never invented for allocation.
   if(!id(l.lineId)||next.has(l.lineId))fail('Exact unique PO lines unavailable');
   const product=item(products.get(l.productId));
   const received=l.received===null||l.received===undefined||l.received===''?null:Number(l.received);
   next.set(l.lineId,{...product,lineId:l.lineId,ordered:l.ordered??null,received:qty(received)?received:null,qty:qty(received)?received:null,associationsComplete:false,allocations:[]});
  }
  po={poId};rows=next;return snapshot();
 }
 function setQuantity(key,value){check();if(!rows.has(key)||!qty(value))fail('Invalid label quantity');rows.get(key).qty=value;return snapshot();}
 function remove(key){check();if(!rows.has(key))fail('Unknown row');rows.delete(key);return snapshot();}
 function prepare(settings={}){check();if([...rows.values()].some(r=>!qty(r.qty)))fail('Enter every label quantity');if(mode==='po')return prepareAllocatedPoLabels({poId:po?.poId,lines:[...rows.values()],settings});return buildLabelPrintRequest({...settings,sourceId:'SELECTED_PRODUCTS',templateId:'Avery_5960',items:[...rows.values()]});}
 return Object.freeze({snapshot,setMode,search,addProducts,loadPo,setQuantity,remove,prepare,dispose,clear});
}
