// Count-owned view for the existing admitted Shared Web host. No login or listener.
import {createProtectedCountRead,protectedLookupKinds} from './protected-read.mjs';
export const inventoryCountingRoute=Object.freeze({id:'count',owner:'Initial Inventory Counting',path:'/tools/inventory-counting/'});
const mounted=new WeakSet();
export function mountInventoryCounting({root,get,onSessionInvalidated,mode='pin-only',reviewedReadTarget}={}){
 if(!root?.ownerDocument||typeof root.replaceChildren!=='function'||typeof onSessionInvalidated!=='function'||mounted.has(root))throw Error('PROTECTED_HOST_REQUIRED');
 const reader=createProtectedCountRead({get,mode,reviewedReadTarget}),doc=root.ownerDocument;
 let closed=false,unsubscribe,epoch=0,busy=false;
 const close=()=>{if(closed)return;closed=true;epoch++;reader.dispose();root.replaceChildren();mounted.delete(root);if(typeof unsubscribe==='function')unsubscribe()};
 mounted.add(root);
 try{
  root.replaceChildren();
  const add=(parent,tag,text='')=>{const n=doc.createElement(tag);n.textContent=text;parent.append(n);return n};
  const section=add(root,'section');add(section,'h2','Initial inventory counting');
  add(section,'p','Protected read-only release. Counts are not being recorded. Shared counting, corrections, imports, finalization and stock application remain unavailable.');
  const status=add(section,'p','');status.setAttribute('role','status');
  const results=add(section,'div'),detail=add(section,'div');
  const button=(parent,label,fn)=>{const b=add(parent,'button',label);b.type='button';b.onclick=fn;return b};
  const show=d=>{detail.replaceChildren();for(const [k,v] of [['Name',d.name],['SKU',d.sku],['Product ID',d.productId],['Variant',d.variantId??'Verified nonvariant'],['Revision',d.revision],['Observed',d.observedAt],['Coverage',d.complete?'Complete returned projection':'Partial returned projection']])add(detail,'p',k+': '+(v??'Unknown'));status.textContent='Product retrieved. No count was recorded.'};
  const work=async(fn,apply)=>{if(closed||busy)return;busy=true;const e=++epoch;detail.replaceChildren();status.textContent='Reading…';try{const data=await fn();if(!closed&&epoch===e)apply(data)}catch{if(!closed&&epoch===e){results.replaceChildren();detail.replaceChildren();status.textContent='Read unavailable or stale. Reopen or search again when authorized.'}}finally{if(!closed&&epoch===e)busy=false}};
  if(mode==='pin-only')status.textContent='Shared session active. Product access has not been released.';
  if(mode==='reviewed'){
   add(section,'p','Reviewed product: '+reader.target.productId+' / '+(reader.target.variantId??'nonvariant'));
   const b=button(section,'Read reviewed product',()=>{if(closed||b.disabled)return;b.disabled=true;void work(reader.reviewed,show)});
  }
  if(mode==='catalog'){
   const label=add(section,'label','Identifier namespace '),select=add(label,'select');
   for(const k of protectedLookupKinds){const o=add(select,'option',k);o.value=k;}
   const field=add(section,'label','Barcode / identifier or product name '),input=add(field,'input');input.type='text';input.maxLength=256;input.autocomplete='off';
   const lookup=kind=>{if(busy||closed)return;results.replaceChildren();void work(()=>reader.lookup({kind,value:input.value,...(kind==='exact'?{namespace:select.value}:{})}),r=>{
    results.replaceChildren();status.textContent=r.status==='AMBIGUOUS'?'Ambiguous identifier — set the physical item aside; no automatic selection.':r.status+' — no count recorded.';
    for(const c of r.candidates){const b=button(results,c.name+' / '+c.productId+' / '+(c.variantId??'nonvariant'),()=>{void work(()=>reader.select({productId:c.productId,variantId:c.variantId}),show)});b.disabled=c.active!==true||!['EXACT_UNIQUE','AMBIGUOUS','CANDIDATES'].includes(r.status);}
   });};
   button(section,'Find identifier',()=>lookup('exact'));button(section,'Search name',()=>lookup('name'));
   input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)lookup('exact')}};
   input.oninput=()=>{if(closed)return;epoch++;busy=false;reader.clear();results.replaceChildren();detail.replaceChildren();status.textContent='Ready to search.'};
   select.onchange=input.oninput;
   status.textContent='Search exact identifiers or product names. Supplier-scoped identifiers are not yet released.';
  }
  unsubscribe=onSessionInvalidated(close);if(typeof unsubscribe!=='function')throw Error('SESSION_INVALIDATION_REQUIRED');if(closed)unsubscribe();
  return Object.freeze({dispose:close});
 }catch(e){close();throw e}
}
