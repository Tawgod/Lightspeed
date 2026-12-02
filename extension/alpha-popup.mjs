import {readFixtureRoutes,renderFixtureNavigation} from './shared-ui/portal-launchers.mjs';
import {APPROVED_SUPPLIER_ORIGINS,captureLocalPreview} from './alpha-capture.mjs';
const status=document.getElementById('status');
const manifest=chrome.runtime.getManifest();
document.getElementById('build-version').textContent='Version '+(manifest.version_name||manifest.version);
const nav=document.getElementById('tools');
const routeStatus=document.getElementById('route-status');
renderFixtureNavigation(nav);
readFixtureRoutes().then(routes=>{
  renderFixtureNavigation(nav,routes);
  routeStatus.textContent=routes.size?'Shared Web previews — fictional only. No store data or employee PINs.':'Preview directory unavailable; tool links disabled.';
});
document.getElementById('detect').addEventListener('click',async()=>{
  try{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(!tab?.id || !/^https:\/\/[^/]+\.retail\.lightspeed\.app\//i.test(tab.url||'')) throw Error('Open Lightspeed in the active tab.');
    const result=await chrome.tabs.sendMessage(tab.id,{type:'HCT_GET_CONTEXT'},{frameId:0});
    status.textContent=result?.saleRef?'Sale context detected.':result?.purchaseOrderId?'PO context detected.':'No supported order context detected.';
  }catch{status.textContent='Open or refresh an active Lightspeed tab, then retry.';}
});
const capture=document.getElementById('capture-preview');
const preview=document.getElementById('capture-result');
if(!APPROVED_SUPPLIER_ORIGINS.length){capture.disabled=true;capture.textContent='Supplier preview — awaiting approved sites';}
capture.addEventListener('click',async()=>{
  capture.disabled=true;preview.replaceChildren();
  try{
    const result=await captureLocalPreview(chrome);
    status.textContent=result.requiresSelection?'Multiple supplier products detected. Selection is not available in this preview.':'Local supplier preview only. No catalog match or saved proposal.';
    if(!result.requiresSelection)for(const [key,value] of Object.entries(result.fields)){
      const row=document.createElement('p');row.textContent=key+': '+(value||'Not supplied');preview.append(row);
    }
  }catch{status.textContent='Supplier capture unavailable. Open an HTTPS supplier product page and retry.';}
  finally{capture.disabled=!APPROVED_SUPPLIER_ORIGINS.length;}
});
