import {TEST_CONFIG,testDestination} from './shared-ui/isolated-test-config.mjs';
const tools=[['split','Split / Recall'],['scanner','Product Scanner'],['labels','Avery labels'],['timeclock','Timeclock'],['orders','Special Orders / Preorders'],['product-manager','Product Manager'],['inventory','Inventory Counting'],['po-companion','PO Companion'],['address','Address helpers']];
const status=document.getElementById('status');
for(const [key,label] of tools){
  const button=document.createElement('button');
  button.type='button';button.textContent=label+' — unavailable';
  button.disabled=true; // admission and per-feature integration required before enabling
  document.getElementById('tools').append(button);
}
document.getElementById('detect').addEventListener('click',async()=>{
  try{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(!tab?.id || !/^https:\/\/[^/]+\.retail\.lightspeed\.app\//i.test(tab.url||'')) throw Error('Open Lightspeed in the active tab.');
    const result=await chrome.tabs.sendMessage(tab.id,{type:'HCT_GET_CONTEXT'},{frameId:0});
    status.textContent=result?.saleRef?'Sale context detected.':result?.purchaseOrderId?'PO context detected.':'No supported order context detected.';
  }catch{status.textContent='Open or refresh an active Lightspeed tab, then retry.';}
});
