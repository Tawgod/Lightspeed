import {renderPortalNavigation} from './shared-ui/portal-launchers.mjs';
import {APPROVED_SUPPLIER_ORIGINS,captureLocalPreview} from './alpha-capture.mjs';
import {reviewManualIdentifier} from './product-scanner/supplier-capture-review.mjs';
const status=document.getElementById('status');
const manifest=chrome.runtime.getManifest();
document.getElementById('build-version').textContent='Version '+(manifest.version_name||manifest.version);
const nav=document.getElementById('tools');
const routeStatus=document.getElementById('route-status');
renderPortalNavigation(nav);
routeStatus.textContent='Website and mounted tool pages use the shared sign-in. Business operations depend on each tool\'s released connections and your permissions.';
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
let captureEpoch=0;
function showSupplierPreview(result,epoch){
 status.textContent=result.requiresSelection?'Multiple supplier products detected. Open one product page and capture again.':result.identifierReviewRequired?'Identifier evidence conflicts or is incomplete. Review the original values.':'Local supplier preview only. No catalog match or saved proposal.';
 if(result.requiresSelection)return;
 for(const [key,value] of Object.entries(result.fields)){
  const row=document.createElement('p');row.textContent=key+': '+(value||'Not supplied');preview.append(row);
 }
 for(const evidence of result.identifierEvidence){
  const row=document.createElement('p');row.textContent='Captured identifier: '+(evidence.raw??'(non-text value)')+(evidence.truncated?' (truncated)':'')+' — '+(evidence.valid?'literal format':'review required');preview.append(row);
 }
 if(!result.identifierReviewRequired&&result.fields.upc)return;
 const kindLabel=document.createElement('label');kindLabel.textContent='Manual identifier type ';
 const kind=document.createElement('select');for(const k of ['UPC','EAN','ISBN','GTIN','CUSTOM','SUPPLIER_SKU','MANUFACTURER_PART']){const option=document.createElement('option');option.value=k;option.textContent=k;kind.append(option);}kindLabel.append(kind);
 const valueLabel=document.createElement('label');valueLabel.textContent=' Manual identifier ';
 const value=document.createElement('input');value.type='text';value.maxLength=256;value.autocomplete='off';valueLabel.append(value);
 const apply=document.createElement('button');apply.type='button';apply.textContent='Review manual identifier';
 const note=document.createElement('p');note.setAttribute('role','status');
 apply.addEventListener('click',()=>{if(epoch!==captureEpoch)return;try{const p=reviewManualIdentifier(result,{kind:kind.value,value:value.value});note.textContent=p.identifierProposal.kind+': '+p.identifierProposal.value+' — unverified local entry. Nothing submitted or saved.';}catch{note.textContent='Enter a valid literal identifier for the selected type.';}});
 for(const control of [kind,value])control.addEventListener(control===kind?'change':'input',()=>{if(epoch===captureEpoch)note.textContent='';});
 preview.append(kindLabel,valueLabel,apply,note);
}
addEventListener('pagehide',()=>{captureEpoch++;preview.replaceChildren();});
if(!APPROVED_SUPPLIER_ORIGINS.length){capture.disabled=true;capture.textContent='Supplier preview — awaiting approved sites';}
capture.addEventListener('click',async()=>{
  if(capture.disabled)return;
  const epoch=++captureEpoch;capture.disabled=true;preview.replaceChildren();
  try{
    const result=await captureLocalPreview(chrome);
    if(epoch===captureEpoch)showSupplierPreview(result,epoch);
  }catch{if(epoch===captureEpoch)status.textContent='Supplier capture unavailable. Open an admitted HTTPS supplier product page and retry.';}
  finally{if(epoch===captureEpoch)capture.disabled=!APPROVED_SUPPLIER_ORIGINS.length;}
});
