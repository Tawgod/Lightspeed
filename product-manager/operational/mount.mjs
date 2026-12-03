// Owner page body mount for the future private shared portal. No standalone server,
// login, vendor client, credentials, writes, fake rows or production fallback.
import {createProductManagerReadConsumer,createReviewedProductReadConsumer} from '../rehearsal/core-alpha-consumer.mjs';
import {bindCoreAlphaView} from '../rehearsal/core-alpha-view.mjs';
import {createWorkspace} from './workspace.mjs';
import {pageBody} from './page-body.mjs';
// Narrow CR-05 presentation; no lookup, reference, label, write or retry path.
function bindReviewedProductRead(root,consumer){
 const doc=root.ownerDocument;let disposed=false;
 const add=(parent,tag,value)=>{const n=doc.createElement(tag);n.textContent=String(value);parent.append(n);return n;};
 const section=add(root,'section','');section.className='hc-pm';
 add(section,'h2','Product Manager — bounded read');
 add(section,'p','One independently admitted product/variant. Catalog search, editing and printing are unavailable in this release.');
 add(section,'p','Reviewed target: '+consumer.target.productId+' / '+(consumer.target.variantId??'nonvariant'));
 const button=add(section,'button','Read reviewed product');button.type='button';button.id='pmReviewedRead';
 const status=add(section,'p','No product read yet.');status.id='pmReviewedStatus';status.setAttribute?.('role','status');
 const details=add(section,'div','');details.id='pmReviewedDetails';
 const display=v=>v===undefined?'Not supplied':v===null?'Unknown':String(v);
 const money=v=>v===undefined?'Not supplied':v===null?'Unknown':v.currency+' '+v.amount+' ('+v.basis+')';
 const collection=(v,format)=>v===undefined?'Not supplied':v.length?v.map(format).join(' · '):'None returned';
 button.onclick=async()=>{
  if(disposed||button.disabled)return;
  button.disabled=true;details.replaceChildren();status.textContent='Reading the reviewed product…';
  try{
   const d=await consumer.read();if(disposed)return;
   const fields=[['Product ID',d.productId],['Variant',d.variantId??'Verified nonvariant'],['Revision',d.revision],['Observed at',d.observedAt],['Coverage',d.complete?'Complete returned projection':'Partial returned projection — other fields not verified'],['Name',display(d.name)],['Primary SKU',display(d.sku)],['Retail',money(d.retail)],['Wholesale',money(d.wholesale)],['Description',display(d.description)],['Category ID',display(d.categoryId)],['Brand ID',display(d.brandId)],['Identifiers',collection(d.identifiers,c=>c.kind+': '+c.value)],['Tag IDs',collection(d.tagIds,display)],['Supplier links',collection(d.supplierLinks,s=>s.supplierId+' · '+display(s.supplierCode)+' · '+money(s.cost))]];
   for(const [label,value] of fields){const row=add(details,'div','');row.className='detail-row';add(row,'span',label);add(row,'span',value);}
   status.textContent='Reviewed product read returned. Read-only; no catalog-wide coverage or write authority established.';
  }catch(e){if(disposed)return;details.replaceChildren();status.textContent=['DENIED','SESSION_REQUIRED'].includes(e?.message)?'Access denied or shared session unavailable.':'Reviewed product read unavailable or invalid.';status.textContent+=' Re-admit and reopen the tool before another attempt.';}
 };
 return Object.freeze({dispose(){disposed=true;consumer.dispose();button.disabled=true;button.onclick=null;details.replaceChildren();status.textContent='Read closed.';}});
}
const mountedRoots=new WeakSet();
export const productManagerRoute=Object.freeze({id:'products',owner:'Product Manager',path:'/tools/product-manager/'});
// Proposed feature-local composition seam for Web/Core/Security review, not an
// authorized browser/session contract. get must use current request-bound Core
// authority. onSessionInvalidated must notify on logout, expiry/revocation or
// scope/identity changes; the host remounts after independent admission.
export function mountProductManager({root,get,onSessionInvalidated,buildLabelPrintRequest,renderLabelPdf,reviewedReadTarget}={}){
 if(!root||typeof root.querySelector!=='function'||typeof root.replaceChildren!=='function'||typeof get!=='function'||typeof onSessionInvalidated!=='function')throw Error('PROTECTED_HOST_REQUIRED');
 if(mountedRoots.has(root))throw Error('PRODUCT_MANAGER_ALREADY_MOUNTED');
 mountedRoots.add(root);
 let view,unsubscribe,closed=false;
 const close=()=>{if(closed)return;closed=true;try{view?.dispose();}finally{mountedRoots.delete(root);root.replaceChildren();if(typeof unsubscribe==='function')unsubscribe();}};
 try{
  const protectedGet=async path=>{if(closed)throw Error('SESSION_REQUIRED');const response=await get(path);if(closed)throw Error('SESSION_REQUIRED');return response;};
  if(reviewedReadTarget!==undefined){
   // Explicit host-selected mode; no user-supplied target input or fallback.
   const narrow=createReviewedProductReadConsumer({get:protectedGet,target:reviewedReadTarget});
   root.replaceChildren();view=bindReviewedProductRead(root,narrow);
  }else{
   // Only reviewed static owner markup; never interpolate provider data as HTML.
   root.innerHTML=pageBody;
   view=bindCoreAlphaView(root,createProductManagerReadConsumer({get:protectedGet}),{extended:true,workspace:createWorkspace({buildLabelPrintRequest}),renderLabelPdf:typeof renderLabelPdf==='function'?async request=>{if(closed)throw Error('SESSION_REQUIRED');const pdf=await renderLabelPdf(request);if(closed)throw Error('SESSION_REQUIRED');return pdf;}:undefined});
  }
  unsubscribe=onSessionInvalidated(close);
  if(typeof unsubscribe!=='function')throw Error('SESSION_INVALIDATION_REQUIRED');
  if(closed)unsubscribe();
  return Object.freeze({dispose:close});
 }catch(e){close();throw e;}
}

// Explicit data-free public presentation. Not an authenticated mount or a
// fallback from failure. Host must dispose and perform independent admission
// before mounting the protected workspace. No connection configuration here.
export function mountProductManagerShell(options={}){
 if(!options||Object.getPrototypeOf(options)!==Object.prototype||Reflect.ownKeys(options).length!==1||!Object.hasOwn(Object.getOwnPropertyDescriptor(options,'root')??{},'value'))throw Error('DATA_FREE_SHELL_REQUIRED');
 const {root}=options;
 if(!root||typeof root.querySelector!=='function'||typeof root.replaceChildren!=='function')throw Error('SHELL_ROOT_REQUIRED');
 if(mountedRoots.has(root))throw Error('PRODUCT_MANAGER_ALREADY_MOUNTED');
 mountedRoots.add(root);let view,closed=false;
 const close=()=>{if(closed)return;closed=true;try{view?.dispose();}finally{mountedRoots.delete(root);root.replaceChildren();}};
 try{
  root.innerHTML=pageBody;
  const doc=root.ownerDocument,notice=doc.createElement('section');notice.className='hc-pm-shell-notice';notice.setAttribute?.('role','status');
  notice.textContent='Product Manager — application shell. Employee authentication and live catalog connection are not enabled. No simulated or actual product records are loaded. You can configure the table layout; search, editing, creation and printing require the shared services.';
  // Root is an exclusive owner container; no external HTML or user data.
  const top=root.querySelector('.hc-pm');if(typeof top?.prepend!=='function')throw Error('SHELL_ROOT_REQUIRED');top.prepend(notice);
  view=bindCoreAlphaView(root,null,{extended:true,workspace:createWorkspace(),disconnected:true});
  return Object.freeze({dispose:close});
 }catch(e){close();throw e;}
}
