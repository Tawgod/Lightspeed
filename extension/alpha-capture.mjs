import {captureSupplierProductPage} from './product-scanner/page-capture.js';
// Explicit user-triggered local preview only. No persistence, submission or matching.
export function eligibleSupplierUrl(value){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&
 !/(^|\.)retail\.lightspeed\.app$/i.test(u.hostname)&&
 !/(^|\.)railway\.app$/i.test(u.hostname);}catch{return false;}
}
export async function captureLocalPreview(api){
 const [tab]=await api.tabs.query({active:true,currentWindow:true});
 if(!tab?.id||!eligibleSupplierUrl(tab.url))throw Error('Open an HTTPS supplier product page.');
 const results=await api.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},func:captureSupplierProductPage});
 const draft=results?.[0]?.result;
 if(!draft||typeof draft.product!=='object'||draft.product===null)throw Error('No product preview available.');
 // Captured supplier values are unverified observations, never catalog identity.
 const fields=['name','supplierSku','upc','brand','msrp','cost'];
 const preview=Object.fromEntries(fields.map(key=>[key,typeof draft.product[key]==='string'?draft.product[key].slice(0,500):'']));
 return {requiresSelection:draft.requiresSelection===true,fields:preview};
}
