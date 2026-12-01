import {captureSupplierProductPage} from './product-scanner/page-capture.js';
// Exact reviewed origins only. Empty until supplier admission is agreed.
export const APPROVED_SUPPLIER_ORIGINS=Object.freeze([]);
export function eligibleSupplierUrl(value,origins=APPROVED_SUPPLIER_ORIGINS){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&
 origins.includes(u.origin)&&!/(^|\.)retail\.lightspeed\.app$/i.test(u.hostname)&&
 !/(^|\.)railway\.app$/i.test(u.hostname);}catch{return false;}
}
export async function captureLocalPreview(api,origins=APPROVED_SUPPLIER_ORIGINS){
 const [tab]=await api.tabs.query({active:true,currentWindow:true});
 if(!tab?.id||!eligibleSupplierUrl(tab.url,origins))throw Error('Supplier page is not admitted for Alpha capture.');
 const [probe]=await api.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},func:()=>location.href});
 if(probe?.frameId!==0||!probe.documentId||probe.result!==tab.url)throw Error('Supplier page changed.');
 const [capture]=await api.scripting.executeScript({target:{tabId:tab.id,documentIds:[probe.documentId]},func:captureSupplierProductPage});
 const draft=capture?.result;
 const [after]=await api.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},func:()=>location.href});
 const [current]=await api.tabs.query({active:true,currentWindow:true});
 if(capture?.frameId!==0||capture.documentId!==probe.documentId||draft?.sourceUrl!==tab.url||
 after?.frameId!==0||after.documentId!==probe.documentId||after.result!==tab.url||
 current?.id!==tab.id||current.url!==tab.url)throw Error('Supplier page changed.');
 if(!draft||typeof draft.product!=='object'||draft.product===null)throw Error('No product preview available.');
 const fields=['name','supplierSku','upc','brand','msrp','cost'];
 const preview=Object.fromEntries(fields.map(key=>[key,typeof draft.product[key]==='string'?draft.product[key].slice(0,500):'']));
 return {requiresSelection:draft.requiresSelection===true,fields:preview};
}
