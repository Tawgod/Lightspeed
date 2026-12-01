// Read-only context probe. No backend calls or Register navigation in unadmitted Alpha.
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id || sender.url!==chrome.runtime.getURL('alpha-popup.html')) return;
  if(message?.type!=='HCT_GET_CONTEXT') return;
  const path=location.pathname;
  const sale=path.match(/\/(?:redirect\/1\.0\/)?sales?\/([0-9a-f-]{36})(?:[/?#]|$)/i);
  const po=path.match(/\/inventory\/purchase-order\/([^/?#]+)/i);
  reply({saleRef:sale?.[1]||null,purchaseOrderId:po?.[1]||null});
});
