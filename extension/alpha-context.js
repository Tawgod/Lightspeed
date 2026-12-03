// Read-only native context; route and invoice hints are not provider identity.
function alphaContext(location,document){
 const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
 const paths=[location.pathname,location.hash?.replace(/^#/,'')||''];
 const poRefs=new Set();let poRoute=false;
 for(const path of paths){
  const po=path.match(/\/inventory\/purchase-order(?:\/([^/?#]+))?(?:[/?#]|$)/i);
  if(po){poRoute=true;if(po[1]&&/^[A-Za-z0-9_-]{1,128}$/.test(po[1]))poRefs.add(po[1]);else poRefs.add(null);}
 }
 if(poRoute)return {saleRef:null,purchaseOrderId:poRefs.size===1?[...poRefs][0]:null};
 const patterns=[new RegExp('/(?:redirect/1\\.0/)?sales?/('+uuid+'|[0-9]+)(?:[/?#]|$)','i'),new RegExp('/(?:register-sale|register_sales|orders?)/('+uuid+')(?:[/?#]|$)','i'),/\/(?:sale|order|invoice)s?\/([0-9]+)(?:[/?#]|$)/i];
 const refs=new Set();
 for(const path of paths){
  for(const pattern of patterns){const match=path.match(pattern);if(match)refs.add(match[1]);}
 }
 const params=new URLSearchParams(location.search);
 for(const key of ['invoice_number','invoiceNumber','invoice','sale_id','saleId','sale_ref']){
  for(const value of params.getAll(key)){if(/^[0-9]+$/.test(value)||new RegExp('^'+uuid+'$','i').test(value))refs.add(value);}
 }
 if(refs.size)return {saleRef:refs.size===1?[...refs][0]:null,purchaseOrderId:null};
 // Restore the original named invoice controls, but only accept a whole literal
 // reference and refuse conflicting observations instead of taking the first.
 const named=['[data-testid*="invoice-number"]','[data-testid*="invoiceNumber"]','[data-qa*="invoice-number"]','[name="invoice_number"]','[aria-label*="Invoice"]','[aria-label*="invoice"]'];
 const exact=/^(?:invoice(?:\s*(?:number|no\.?))?\s*[#:]?\s*)?([0-9]{1,12})$/i;
 for(const element of [...document.querySelectorAll(named.join(','))].slice(0,60)){
  if(element.hidden||element.closest?.('[hidden],[aria-hidden="true"]'))continue;
  for(const value of [element.value,element.textContent,element.getAttribute?.('aria-label')]){
   const match=String(value??'').trim().match(exact);if(match)refs.add(match[1]);
  }
 }
 for(const heading of [...document.querySelectorAll('h1,h2,h3,[role="heading"]')].slice(0,30)){
  const m=String(heading.textContent||'').trim().match(/\b(?:invoice|sale)(?:\s*(?:number|no\.?))?\s*[#:]?\s*([0-9]{1,12})\b/i);
  if(m)refs.add(m[1]);
 }
 return {saleRef:refs.size===1?[...refs][0]:null,purchaseOrderId:null};
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL('alpha-popup.html'))return;
 if(message?.type!=='HCT_GET_CONTEXT')return;
 reply(alphaContext(location,document));
});
