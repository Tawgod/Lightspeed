// Read-only native context; route and invoice hints are not provider identity.
function alphaContext(location,document){
 const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
 const po=location.pathname.match(/\/inventory\/purchase-order\/([^/?#]+)/i);
 if(po)return {saleRef:null,purchaseOrderId:po[1]};
 const patterns=[new RegExp('/(?:redirect/1\\.0/)?sales?/('+uuid+'|[0-9]+)(?:[/?#]|$)','i'),new RegExp('/(?:register-sale|register_sales|orders?)/('+uuid+')(?:[/?#]|$)','i'),/\/(?:sale|order|invoice)s?\/([0-9]+)(?:[/?#]|$)/i];
 const refs=new Set();
 for(const path of [location.pathname,location.hash?.replace(/^#/,'')||'']){
  for(const pattern of patterns){const match=path.match(pattern);if(match)refs.add(match[1]);}
 }
 const params=new URLSearchParams(location.search);
 for(const key of ['invoice_number','invoiceNumber','invoice','sale_id','saleId','sale_ref']){
  for(const value of params.getAll(key)){if(/^[0-9]+$/.test(value)||new RegExp('^'+uuid+'$','i').test(value))refs.add(value);}
 }
 if(refs.size)return {saleRef:refs.size===1?[...refs][0]:null,purchaseOrderId:null};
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
