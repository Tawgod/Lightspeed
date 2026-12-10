import {readFileSync} from 'node:fs';
// Native workflow adapters owned by each tool, not shared navigation.
// Only explicit current session events enable controls; no PIN or actor handling.
const scanner=String.raw`(()=>{const root=document.querySelector('.scanner-operational');if(!root)return;const find=id=>document.getElementById(id),mode=find('lookup-mode'),kind=find('scan-kind'),code=find('scan-identifier'),button=find('scan-find'),table=root.querySelector('#lookup tbody'),notice=root.querySelector('.notice'),selected=root.querySelector('#lookup .workspace>div:nth-child(2)');let active=null,epoch=0;
const clear=()=>{table.replaceChildren();const tr=table.insertRow(),td=tr.insertCell();td.colSpan=4;td.textContent='No results loaded.';selected.querySelector('p').textContent='No product selected.';for(const x of selected.querySelectorAll('input'))x.value=''};
const stop=()=>{epoch++;active=null;[kind,code,button].forEach(x=>x.disabled=true);code.value='';clear();mode.textContent='Sign in for catalog access';notice.textContent='Product lookup requires assigned access. Other scanner workflows are not yet connected.'};
kind.replaceChildren(...['SKU','UPC','EAN','ISBN','CUSTOM','ITF','JAN','NAME'].map(k=>new Option(k==='NAME'?'Product name':k,k)));
async function search(){if(!active||!code.value.trim())return;const c=active,n=++epoch;clear();mode.textContent='Searching catalog…';try{const r=await c.get('/api/hc/v1/catalog/'+(kind.value==='NAME'?'search?'+new URLSearchParams({q:code.value.trim(),limit:'100'}):'lookup?'+new URLSearchParams({kind:kind.value,value:code.value.trim()})));if(n!==epoch)return;const d=r.body?.data;if(r.status!==200||r.body.version!=='hc.alpha.read/1'||!Array.isArray(d?.candidates))throw Error();mode.textContent=d.candidates.length?'Select the correct product. Results may be incomplete.':'No verified candidate returned; coverage may be incomplete.';table.replaceChildren();for(const p of d.candidates){const tr=table.insertRow(),cell=tr.insertCell(),b=document.createElement('button');b.type='button';b.textContent=p.name;cell.append(b);for(const v of [p.productId,p.variantId??'Standard',p.active===undefined?'Unknown':p.active?'Active':'Inactive'])tr.insertCell().textContent=v;b.onclick=async()=>{const e=++epoch;try{const v=await c.get('/api/hc/v1/products/'+encodeURIComponent(p.productId)+'?variantId='+encodeURIComponent(p.variantId??''));if(e!==epoch)return;const d=v.body?.data;if(v.status!==200||d?.productId!==p.productId||d.variantId!==p.variantId)throw Error();selected.querySelector('p').textContent=d.name;const inputs=selected.querySelectorAll('input');inputs[0].value=d.sku??'';inputs[1].value=d.retail?.amount??'';mode.textContent='Verified product detail.'}catch{if(e===epoch)mode.textContent='Product detail unavailable.'}}}}catch{if(n===epoch)mode.textContent='Catalog request unavailable.'}}
button.onclick=search;code.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)void search()}});
window.addEventListener('hc:tool-session-ready',e=>{if(e.detail.tool!=='scanner')return;active=e.detail;[kind,code,button].forEach(x=>x.disabled=false);code.placeholder='Scan or enter exact identifier';mode.textContent='Catalog connected · Identifier or product name';notice.textContent='Live product lookup is available. Product creation is available in the native Create product section; supplier document and purchase order workflows are still being integrated.';active.onSessionInvalidated(stop)});stop()})();`;
const orders=String.raw`(()=>{const root=document.getElementById('orders-app'),open=document.getElementById('hc-new-customer'),panel=document.getElementById('hc-customer-create'),form=panel?.querySelector('form'),status=panel?.querySelector('[role=status]'),check=panel?.querySelector('[data-check]');if(!root||!open||!form||!status||!check)return;let active=null,busy=false,pending=null,storageOk=true;const key='hc-alpha-pending-orders',uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);try{pending=sessionStorage.getItem(key);if(pending!==null&&!uuid(pending))storageOk=false}catch{storageOk=false}const controls=[...form.elements];const update=()=>{open.disabled=!active;controls.forEach(x=>x.disabled=!active||busy||!!pending||!storageOk);check.disabled=!active||busy||!uuid(pending)||!storageOk};const setPending=v=>{try{if(v)sessionStorage.setItem(key,v);else sessionStorage.removeItem(key);pending=v;update();return true}catch{storageOk=false;status.textContent='Receipt storage unavailable. Do not resubmit.';update();return false}};const stop=()=>{active=null;form.reset();panel.hidden=true;update();root.querySelector('.notice').textContent='Sign in for customer creation. Order records and order saving are not yet connected.'};const result=r=>{if(!active)return;const b=r.body;if(r.status===200&&b?.retryAllowed===false&&b.state==='verified'&&b.result?.requestId===pending&&uuid(b.result.providerId)&&/^alpha2-[a-f0-9]{64}$/.test(b.result.revision??'')){status.textContent='Customer created and verified.';form.reset();setPending(null);window.dispatchEvent(new CustomEvent('hc:customer-created',{detail:{customerId:b.result.providerId}}))}else if(r.status===200&&b?.retryAllowed===false&&['conflict','revision_conflict'].includes(b.state)){status.textContent='Not applied. Review the customer before retrying.';setPending(null)}else status.textContent='Outcome unconfirmed. Check the original receipt; do not submit again. Request ID: '+pending};open.onclick=()=>{panel.hidden=false;status.textContent=pending?'Check the previous receipt: '+pending:'Create a real Lightspeed customer.'};form.onsubmit=async e=>{e.preventDefault();if(!active||busy||pending||!storageOk)return;const c=active;const val=n=>form.elements.namedItem(n).value.trim();const input={first_name:val('first_name'),last_name:val('last_name'),email:val('email')||null,phone:val('phone')||null};if(!input.first_name||!input.last_name)return;if(!window.confirm('Create this real Lightspeed customer?')||active!==c)return;if(!setPending(crypto.randomUUID()))return;busy=true;update();status.textContent='Saving customer…';try{const r=await c.mutate({operation:'customer.create',requestId:pending,input});if(active===c)result(r)}catch{if(active===c)status.textContent='Outcome unconfirmed. Check the original receipt.'}finally{busy=false;update()}};check.onclick=async()=>{if(!active||busy||!pending)return;const c=active;busy=true;update();try{const r=await c.mutationStatus(pending);if(active===c)result(r)}catch{if(active===c)status.textContent='Receipt unavailable. Do not submit again.'}finally{busy=false;update()}};window.addEventListener('hc:tool-session-ready',e=>{if(e.detail.tool!=='orders')return;active=e.detail;update();root.querySelector('.notice').textContent='Customer lookup, name search and SKU lookup are connected. UPC and supplier-code coverage and order saving are not yet connected.';active.onSessionInvalidated(stop)});stop()})();`;
// Compile the existing reviewed controller into the exact mounted page.
// The host only supplies explicit, already-authorized Orders ports.
function compactSaveBundle(){
 const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
 const plan=read('./orders-entry-plan.mjs').replaceAll('export function ','function ').replaceAll('export async function ','async function ');
 const flow=read('./orders-entry-flow.mjs').replace(/^import[^\n]*\n/,'').replace('export function createOrdersEntryFlow','function createOrdersEntryFlow');
 const ui=read('./orders-entry-compact-save.mjs').replace(/^import[^\n]*\n/,'').replace('export function mountCompactOrderSave','function mountCompactOrderSave');
 return 'const mountCompactOrderSave=(()=>{const {validateOrderEntryDraft,validateOrderProductDraft}=(()=>{'+plan+';return {validateOrderEntryDraft,validateOrderProductDraft}})();'+flow+'\n'+ui+';return mountCompactOrderSave})();';
}
export function connectNativeWorkflow(file,html){
 if(file==='scanner.html'){const mark='<section id="capture">';if(html.split(mark).length!==2)throw Error('SCANNER_CREATE_SEAM_CHANGED');return html.replace(mark,scannerCreateForm+mark).replace('</body>', '<script>'+scanner+'\n'+scannerProductIntent.toString()+'\n('+connectScannerCreate.toString()+')();</script></body>');}
 if(file==='orders.html'){
  const old='<button type="button" disabled>New customer</button></div><div id="customerResults">';
  if(html.split(old).length!==2)throw Error('ORDERS_CUSTOMER_SEAM_CHANGED');
  html=compactOrdersShell(html);
  return html.replace(old,'<button type="button" disabled id="hc-new-customer">New customer</button></div><div id="hc-customer-create" hidden><h3>Create customer</h3><form autocomplete="off"><div class="toolbar"><label class="field">First name<input name="first_name" required maxlength="128" disabled></label><label class="field">Last name<input name="last_name" required maxlength="128" disabled></label><label class="field">Email (optional)<input name="email" type="email" maxlength="256" disabled></label><label class="field">Phone (optional)<input name="phone" maxlength="64" disabled></label><button type="submit" disabled>Create customer</button></div></form><button type="button" data-check disabled>Check saved receipt</button><p role="status"></p></div><div id="customerResults">').replace('</body>','<script>'+orders+'\n'+scannerProductIntent.toString()+'\n('+connectScannerCreate.toString()+')(\'orders\');\n'+compactSaveBundle()+'\n('+connectOrdersSelection.toString()+')(mountCompactOrderSave);</script></body>');
 }
 return html;
}

 // Shared intent builder for the native Scanner form, not a grant or vendor client.
 // No inferred supplier, tax, inventory default, empty reference or automatic match.
 export function scannerProductIntent(values){
  const clean=(v,max=256)=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
  const money=v=>typeof v==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(v);
  const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
  const {name,sku,retail,description,brandId,categoryId,codeKind,code,supplierId,supplierCode,supplierPrice,trackInventory}=values;
  if(!clean(name)||!clean(sku)||!money(retail))throw Error('Enter a valid name, exact SKU and nonnegative retail amount.');
  const input={name,sku,retail,codes:[{kind:'CUSTOM',value:sku}]};
  if(description){if(typeof description!=='string'||description.length>2000||description.trim()!==description||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(description))throw Error('Description must be at most 2000 characters.');input.description=description}
  for(const [key,value] of [['brandId',brandId],['categoryId',categoryId]])if(value){if(!uuid(value))throw Error('Choose a verified reference.');input[key]=value}
  if(code||codeKind){if(!['UPC','EAN','ISBN','ITF','JAN'].includes(codeKind)||!clean(code))throw Error('Choose a supported identifier type and exact identifier.');input.codes.push({kind:codeKind,value:code})}
  if(supplierId||supplierCode||supplierPrice){if(!uuid(supplierId)||supplierCode&&!clean(supplierCode)||supplierPrice&&!money(supplierPrice))throw Error('Choose an exact supplier and valid supplier-specific cost/code.');input.suppliers=[{supplierId,code:supplierCode||null,price:supplierPrice||null}]}
  if(trackInventory==='yes'||trackInventory==='no')input.trackInventory=trackInventory==='yes';
  else if(trackInventory)throw Error('Choose a supported tracking option.');
  if(JSON.stringify({operation:'product.create',requestId:'00000000-0000-4000-8000-000000000000',input}).length>4096)throw Error('Product request is too large.');
  return input;
 }
 const scannerCreateForm='<section id="scanner-create"><h2>Create product</h2><p>Create a real standard Lightspeed product after reviewing the exact identifiers and supplier. No stock quantity or reorder changes are made.</p><form id="scanner-create-form" autocomplete="off"><div class="grid"><label>Product name<input name="name" required maxlength="256" disabled></label><label>Primary SKU / custom code<input name="sku" required maxlength="256" disabled></label><label>Retail price (USD, ex-tax)<input name="retail" required inputmode="decimal" maxlength="17" disabled></label><label>Additional identifier type<select name="codeKind" disabled><option value="">None</option><option>UPC</option><option>EAN</option><option>ISBN</option><option>ITF</option><option>JAN</option></select></label><label>Additional identifier<input name="code" maxlength="256" disabled></label><label>Brand<select name="brandId" disabled><option value="">Not specified</option></select></label><label>Category<select name="categoryId" disabled><option value="">Not specified</option></select></label><label>Supplier<select name="supplierId" disabled><option value="">Not specified</option></select></label><label>Supplier item code<input name="supplierCode" maxlength="256" disabled></label><label>Supplier cost (USD, ex-tax)<input name="supplierPrice" inputmode="decimal" maxlength="17" disabled></label><label>Track inventory<select name="trackInventory" disabled><option value="">Use provider default</option><option value="yes">Yes</option><option value="no">No</option></select></label></div><label>Description<textarea name="description" maxlength="2000" rows="3" disabled></textarea></label><button type="button" id="scanner-create-refs" disabled>Load brands, categories and suppliers</button><p id="scanner-create-ref-status" role="status"></p><button type="submit" disabled>Review and create in Lightspeed</button></form><button type="button" id="scanner-create-check" disabled>Check original receipt</button><p id="scanner-create-status" role="status">Sign in with assigned access to create products.</p></section>';
 function connectScannerCreate(tool='scanner'){
  const f=document.getElementById('scanner-create-form'),check=document.getElementById('scanner-create-check'),refs=document.getElementById('scanner-create-refs'),status=document.getElementById('scanner-create-status'),refStatus=document.getElementById('scanner-create-ref-status');
  if(!f||!check||!refs||!status||!refStatus)return;
  const key='hc.'+tool+'.product-create.pending.v1',uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),names=['brandId','categoryId','supplierId'],fields=[...f.elements];
  let c=null,busy=false,pending=null,storageOk=true,referenceEpoch=0,available=new Map();
  try{pending=sessionStorage.getItem(key);if(pending!==null&&!uuid(pending))storageOk=false}catch{storageOk=false}
  function update(){const disabled=!c||busy||!!pending||!storageOk;for(const x of fields)x.disabled=disabled;for(const name of names)f.elements.namedItem(name).disabled=disabled||!available.has(name);check.disabled=!c||busy||!uuid(pending)||!storageOk}
  function resetReferences(){available.clear();for(const name of names)f.elements.namedItem(name).replaceChildren(new Option('Not specified',''));refStatus.textContent=''}
  function stop(){c=null;referenceEpoch++;f.reset();resetReferences();status.textContent='Sign in with assigned access to create products.';update()}
  function savePending(value){try{if(value===null)sessionStorage.removeItem(key);else sessionStorage.setItem(key,value);pending=value;return true}catch{storageOk=false;status.textContent='Receipt storage unavailable. Do not submit again; retain the request ID.';return false}}
  function result(r,requestId){const b=r.body;
   if(r.status===200&&b?.retryAllowed===false&&b.state==='verified'&&b.result?.requestId===requestId&&uuid(b.result.providerId)&&/^alpha2-[a-f0-9]{64}$/.test(b.result.revision??'')){
    status.textContent='Created and independently verified. Product ID: '+b.result.providerId+' · Request ID: '+requestId;f.reset();savePending(null);window.dispatchEvent(new CustomEvent('hc:product-created',{detail:{tool,productId:b.result.providerId}}));
   }else if(r.status===200&&b?.retryAllowed===false&&['conflict','revision_conflict'].includes(b.state)){
    status.textContent='Not applied. Review the exact product and existing matches before another attempt. Request ID: '+requestId;savePending(null);
   }else status.textContent='Outcome unconfirmed. Do not resubmit. Check original receipt: '+requestId;
  }
  refs.onclick=async()=>{if(!c||busy||pending)return;const active=c,e=++referenceEpoch;busy=true;resetReferences();update();refStatus.textContent='Loading current references…';
   try{for(const [name,kind] of [['brandId','brands'],['categoryId','categories'],['supplierId','suppliers']]){
     const r=await active.get('/api/hc/v1/'+kind);if(c!==active||e!==referenceEpoch)return;
     const b=r.body,d=b?.data;
     if(r.status!==200||b.version!=='hc.alpha.read/1'||b.readOnly!==true||typeof b.complete!=='boolean'||!Array.isArray(d)||d.some(x=>!uuid(x?.id)||typeof x.name!=='string'||!x.name.trim())||new Set(d.map(x=>x.id)).size!==d.length)throw Error();
     const select=f.elements.namedItem(name);select.replaceChildren(new Option('Not specified',''),...d.map(x=>new Option(x.name+' · '+x.id,x.id)));available.set(name,new Set(d.map(x=>x.id)));
    }refStatus.textContent='References loaded. Select the exact supplier, brand or category if applicable; omitted references are not inferred.';
   }catch{if(c===active&&e===referenceEpoch){resetReferences();refStatus.textContent='Reference lookup unavailable. No reference selection is retained.'}}
   finally{busy=false;update()}
  };
  f.onsubmit=async event=>{event.preventDefault();if(!c||busy||pending||!storageOk)return;
   const active=c,val=n=>f.elements.namedItem(n).value.trim();
   let input;try{const values=Object.fromEntries(['name','sku','retail','description','brandId','categoryId','codeKind','code','supplierId','supplierCode','supplierPrice','trackInventory'].map(n=>[n,val(n)]));for(const name of names)if(values[name]&&!available.get(name)?.has(values[name]))throw Error('Load and choose an exact current reference.');input=scannerProductIntent(values)}catch(e){status.textContent=e.message;return}
   if(!window.confirm('Create this real product in Lightspeed?\n\n'+JSON.stringify(input,null,2)))return;
   const requestId=crypto.randomUUID();if(!savePending(requestId)){update();return}
   busy=true;update();status.textContent='Creating product and verifying provider readback… Request ID: '+requestId;
   try{const r=await active.mutate({operation:'product.create',requestId,input});if(c===active)result(r,requestId)}
   catch{if(c===active)status.textContent='Outcome unconfirmed. Do not resubmit. Check original receipt: '+requestId}
   finally{busy=false;update()}
  };
  check.onclick=async()=>{if(!c||busy||!uuid(pending)||!storageOk)return;const active=c,requestId=pending;busy=true;update();
   try{const r=await active.mutationStatus(requestId);if(c===active)result(r,requestId)}catch{if(c===active)status.textContent='Receipt unavailable. Do not resubmit. Request ID: '+requestId}finally{busy=false;update()}
  };
  window.addEventListener('hc:tool-session-ready',event=>{if(event.detail.tool!==tool)return;c=event.detail;status.textContent=!storageOk?'Receipt storage unavailable. Product creation disabled.':pending?'Check the previous receipt: '+pending:'Review all fields before creating a real product.';c.onSessionInvalidated(stop);update()});
  stop();
 }

export function compactOrdersShell(html){
 const rep=(a,b)=>{if(html.split(a).length!==2)throw Error('ORDERS_COMPACT_SEAM_CHANGED');html=html.replace(a,b)};
 rep('data-tab="orderList" aria-pressed="true"','data-tab="orderList" aria-pressed="false"');
 rep('data-tab="specialOrderEntry" aria-pressed="false"','data-tab="specialOrderEntry" aria-pressed="true"');
 rep('id="orderList"><h2>','id="orderList" hidden><h2>');
 rep('id="specialOrderEntry" hidden><h2>','id="specialOrderEntry"><h2>');
 const start=html.indexOf('<h3>2. Items</h3>'),end=html.indexOf('<h3>3. Review order</h3>');
 if(start<0||end<=start)throw Error('ORDERS_ITEM_EDITOR_SEAM_CHANGED');
 html=html.slice(0,start)+'<h3>2. Items</h3><div class="toolbar hc-quick"><label class="field">Quick add<input id="quickAddItem" autocomplete="off" placeholder="SKU, UPC, supplier code or item name" disabled></label><button type="button" id="alphaQuickAdd" disabled>Quick Add</button><button type="button" class="secondary" id="alphaOpenItem" disabled>Add / search item</button><button type="button" class="secondary" id="hc-order-new-product" disabled>New item</button></div><div id="itemEditor" hidden><div class="toolbar"><label class="field">Item name<input id="newProductName" autocomplete="off" disabled></label><label class="field">Any identifier<input id="newProductSearch" autocomplete="off" placeholder="SKU, UPC, ISBN, custom, supplier code" disabled></label><button type="button" id="alphaFindProduct" disabled>Find item</button></div></div><div class="toolbar"><label class="field hc-qty">Quantity<input id="orderQty" type="number" min="1" max="2147483647" value="1" disabled></label><label class="field hc-kind">Order type<select id="newStatus" disabled><option value="OOS">Special order</option><option value="PREORDER">Individual preorder</option></select></label><label class="field">Item notes<input id="newNotes" maxlength="2000" autocomplete="off" disabled></label></div><p id="selectedProduct" role="status">No product selected</p><p id="alphaProductDetailResult" hidden></p><dialog id="hc-order-matches" aria-labelledby="hc-order-match-title"><div class="toolbar"><h2 id="hc-order-match-title">Match item</h2><button type="button" class="secondary" id="hc-order-close-matches">Close</button></div><div id="newProductResults"></div><button type="button" id="hc-order-create-from-match">Create new item</button></dialog><div id="hc-order-create-product" hidden>'+scannerCreateForm+'<button type="button" class="secondary" id="hc-order-close-create">Close product form</button></div>'+html.slice(end);
 rep('</style></head>','</style><style>#orders-app #specialOrderEntry{padding:10px 12px}#orders-app #specialOrderEntry h3{margin:10px 0 4px}#orders-app #specialOrderEntry .toolbar{margin:4px 0;gap:6px}#orders-app #specialOrderEntry .field{gap:2px}#orders-app #specialOrderEntry input,#orders-app #specialOrderEntry select,#orders-app #specialOrderEntry button{padding:5px 8px;min-height:32px}#orders-app #specialOrderEntry p{margin:4px 0}#orders-app #specialOrderEntry th,#orders-app #specialOrderEntry td{padding:5px 7px;white-space:normal}#orders-app #specialOrderEntry table{min-width:460px}#orders-app .hc-qty{flex:0 1 90px}#orders-app .hc-kind{flex:0 1 175px}#orders-app .hc-quick{padding:6px;background:#f8f3e7;border:1px solid #e6d4b2;border-radius:6px}#orders-app #customerSearch{max-width:420px}#orders-app #customerProfile{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#orders-app #customerSummary{flex:1}#orders-app #hc-order-matches{width:min(850px,94vw);max-height:85vh;overflow:auto;border:1px solid #bdcfe2;border-radius:9px;padding:12px;color:inherit;background:white}#orders-app #hc-order-matches::backdrop{background:#14283e80}#orders-app #hc-order-matches h2{flex:1}#orders-app #hc-order-create-product .grid{grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr));gap:6px}#orders-app #hc-order-create-product input,#orders-app #hc-order-create-product select{width:100%}#orders-app #hc-order-create-product label{display:grid;gap:2px}#orders-app #hc-order-create-product{padding:8px;border:1px solid #ccdced;border-radius:6px}#orders-app #stagedOrderRows input{width:100%;min-width:70px}#orders-app #stagedOrderRows input[type=number]{max-width:76px}@media(max-width:640px){#orders-app #specialOrderEntry .hc-qty{flex-basis:90px}#orders-app #specialOrderEntry .hc-kind{flex:1 1 160px}#orders-app #specialOrderEntry button{min-height:40px}}</style></head>');
 return html;
}

function connectOrdersSelection(mountSave){
 const root=document.getElementById('orders-app'),el=id=>document.getElementById(id);
 if(!root)return;
 const customerSearch=el('customerSearch'),findCustomer=el('alphaFindCustomer'),customerResults=el('customerResults'),customerLabel=el('selectedCustomer'),profile=el('customerProfile'),summary=el('customerSummary');
 const quick=el('quickAddItem'),quickAdd=el('alphaQuickAdd'),nameInput=el('newProductName'),codeInput=el('newProductSearch'),findProduct=el('alphaFindProduct'),results=el('newProductResults'),label=el('selectedProduct'),newProduct=el('hc-order-new-product'),createBox=el('hc-order-create-product'),editor=el('itemEditor'),openEditor=el('alphaOpenItem'),dialog=el('hc-order-matches'),qty=el('orderQty'),type=el('newStatus'),notes=el('newNotes'),orderNotes=el('orderNotes'),rows=el('stagedOrderRows');
 let c=null,ce=0,pe=0,customerId=null,lines=[],busy=false,lastQuery=null,saveMount=null;
 const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
 const valid=r=>r.status===200&&r.body?.version==='hc.alpha.read/1'&&r.body.readOnly===true&&r.body.revision==='hc-live-catalog-2026-10-v1'&&typeof r.body.complete==='boolean';
 const customer=x=>x&&id(x.customerId)&&Object.keys(x).every(k=>k==='customerId'||['first_name','last_name','email','phone','mobile'].includes(k)&&typeof x[k]==='string'&&x[k].length<=256);
 const member=x=>x&&id(x.productId)&&(x.variantId===null||x.variantId===x.productId)&&typeof x.name==='string'&&x.name.length>0&&x.name.length<=256;
 const name=x=>[x.first_name,x.last_name].filter(Boolean).join(' ')||'Name not supplied';
 const button=(parent,label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;parent.append(b)};
 const cell=(tr,value)=>{const td=tr.insertCell();td.textContent=value;return td};
 function table(parent,headers){const wrap=document.createElement('div');wrap.className='table-wrap';const t=document.createElement('table'),tr=t.createTHead().insertRow();for(const h of headers){const th=document.createElement('th');th.scope='col';th.textContent=h;tr.append(th)}wrap.append(t);parent.append(wrap);return t.createTBody()}
 function update(){for(const x of [customerSearch,findCustomer,el('hc-new-customer')])x.disabled=!c||lines.length>0;for(const x of [quick,quickAdd,nameInput,codeInput,findProduct,newProduct,openEditor,qty,type,notes])x.disabled=!c||!customerId||busy;orderNotes.disabled=!c||!customerId}
 function closeMatches(){if(dialog.open)dialog.close();results.replaceChildren()}
 function clearCustomer(){ce++;customerId=null;customerResults.replaceChildren();customerLabel.textContent='No customer selected';summary.replaceChildren();profile.hidden=true;update()}
 function clearProduct(){pe++;busy=false;closeMatches();label.textContent='No product selected';lastQuery=null;update()}
 function renderDraft(){rows.replaceChildren();for(const [i,line] of lines.entries()){
  const tr=rows.insertRow();cell(tr,line.name);cell(tr,line.sku??'—');
  const q=document.createElement('input');q.type='number';q.min='1';q.max='2147483647';q.value=String(line.quantity);q.setAttribute('aria-label','Quantity for '+line.name);q.onchange=()=>{const v=Number(q.value);if(Number.isSafeInteger(v)&&v>=1&&v<=2147483647)line.quantity=v;else q.value=String(line.quantity)};cell(tr,'').append(q);
  const kind=document.createElement('select');kind.setAttribute('aria-label','Order type for '+line.name);kind.append(new Option('Special order','OOS'),new Option('Individual preorder','PREORDER'));kind.value=line.status;kind.onchange=()=>line.status=kind.value;cell(tr,'').append(kind);
  const n=document.createElement('input');n.maxLength=2000;n.value=line.notes;n.setAttribute('aria-label','Notes for '+line.name);n.oninput=()=>line.notes=n.value;cell(tr,'').append(n);button(cell(tr,''),'Remove',()=>{lines.splice(i,1);renderDraft();update()})
 }update()}
 function clear(){lines=[];renderDraft();clearCustomer();clearProduct();customerSearch.value=quick.value=nameInput.value=codeInput.value=notes.value=orderNotes.value='';qty.value='1';type.value='OOS';createBox.hidden=true;editor.hidden=true}
 function stop(){c=null;clear()}
 async function chooseCustomer(target,active,epoch){
  if(!c||c!==active||epoch!==ce||!id(target)||lines.length)return;const n=++ce;customerId=null;update();customerLabel.textContent='Verifying customer…';summary.replaceChildren();profile.hidden=true;
  try{const r=await active.get('/api/hc/v1/customers/'+encodeURIComponent(target));if(c!==active||n!==ce)return;const d=r.body?.data;if(!valid(r)||!r.body.complete||!customer(d)||d.customerId!==target)throw Error();
   customerId=target;customerLabel.textContent=name(d);summary.textContent=[d.phone,d.mobile,d.email].filter(Boolean).join(' · ');profile.hidden=false;customerResults.replaceChildren();update();quick.focus();
  }catch{if(c===active&&n===ce)customerLabel.textContent='Customer detail unavailable; no customer selected.'}
 }
 findCustomer.onclick=async()=>{if(!c||lines.length)return;const q=customerSearch.value.trim();clearCustomer();clearProduct();if(q.length<2||q.length>256){customerResults.textContent='Enter at least two characters.';return}const active=c,n=ce;customerResults.textContent='Searching customers…';
  try{const r=await active.get('/api/hc/v1/customers/search?'+new URLSearchParams({q}));if(c!==active||n!==ce)return;const a=r.body?.data;if(!valid(r)||!Array.isArray(a)||a.length>20||a.some(x=>!customer(x))||new Set(a.map(x=>x.customerId)).size!==a.length)throw Error();
   customerResults.textContent=a.length?(r.body.complete?'Select the exact customer.':'Select the exact customer. Search coverage may be incomplete.'):(r.body.complete?'No matching customer found.':'No candidate returned; this does not prove that the customer does not exist.');
   if(a.length){const body=table(customerResults,['Name','Phone','Email','']);const key=x=>JSON.stringify([name(x),x.phone??'',x.mobile??'',x.email??'']);for(const x of a){const tr=body.insertRow();cell(tr,name(x));cell(tr,[x.phone,x.mobile].filter(Boolean).join(' / ')||'—');cell(tr,x.email||'—');const td=cell(tr,'');if(a.filter(y=>key(y)===key(x)).length!==1)td.textContent='Identical contact details — verify separately';else button(td,'Use',()=>chooseCustomer(x.customerId,active,n))}}
  }catch{if(c===active&&n===ce)customerResults.textContent='Customer search unavailable.'}
 };
 customerSearch.oninput=()=>{if(!lines.length){clearCustomer();clearProduct()}};customerSearch.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)findCustomer.click()}};
 async function chooseProduct(t,active,epoch){
  if(!c||c!==active||epoch!==pe||!member(t)||!customerId)return;const n=++pe,owner=customerId,quantity=Number(qty.value),status=type.value,itemNotes=notes.value;
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>2147483647||!['OOS','PREORDER'].includes(status)||itemNotes.length>2000||lines.length>=50){label.textContent='Review quantity and notes; maximum 50 draft lines.';busy=false;update();return}
  busy=true;update();closeMatches();label.textContent='Verifying selected product…';
  try{const s=await active.get('/api/hc/v1/catalog/selection?'+new URLSearchParams({productId:t.productId,variantId:t.variantId??''}));if(c!==active||n!==pe||customerId!==owner)return;const a=s.body?.data;if(!valid(s)||!s.body.complete||a?.status!=='VERIFIED_SELECTION'||a.candidates?.length!==1||a.candidates[0].productId!==t.productId||a.candidates[0].variantId!==t.variantId)throw Error();
   const r=await active.get('/api/hc/v1/products/'+encodeURIComponent(t.productId)+'?'+new URLSearchParams({variantId:t.variantId??''}));if(c!==active||n!==pe||customerId!==owner)return;const d=r.body?.data;if(!valid(r)||!member(d)||d.productId!==t.productId||d.variantId!==t.variantId)throw Error();
   lines.push({productId:d.productId,variantId:d.variantId,name:d.name,sku:typeof d.sku==='string'?d.sku:null,quantity,status,notes:itemNotes});renderDraft();label.textContent='Added: '+d.name+(d.sku?' · '+d.sku:'');quick.value=nameInput.value=codeInput.value=notes.value='';qty.value='1';type.value='OOS';createBox.hidden=true;lastQuery=null;
  }catch{if(c===active&&n===pe)label.textContent='Product detail unavailable; no item added.'}
  finally{if(c===active&&n===pe){busy=false;update();quick.focus()}}
 }
 async function search(query){
  if(!c||busy||!customerId)return;clearProduct();const active=c,n=pe,owner=customerId;lastQuery=query;
  if(!Object.values(query).some(Boolean)||Object.values(query).some(v=>v.length>256)){label.textContent='Enter a name or identifier.';return}
  busy=true;update();label.textContent='Searching catalog…';
  try{
   // Current admitted Core supports name search and exact SKU lookup separately.
   // Neither currently proves coverage of every barcode or supplier namespace.
   const quickQuery=query.query??'',nameQuery=quickQuery||query.name||'',skuQuery=quickQuery||query.identifier||'';
   const reads=[];if(nameQuery)reads.push(active.get('/api/hc/v1/catalog/search?'+new URLSearchParams({q:nameQuery,limit:'100'})));
   if(skuQuery)reads.push(active.get('/api/hc/v1/catalog/lookup?'+new URLSearchParams({kind:'SKU',value:skuQuery})));
   const responses=await Promise.all(reads);if(c!==active||n!==pe||customerId!==owner)return;
   for(const r of responses){const a=r.body?.data?.candidates;if(!valid(r)||!Array.isArray(a)||a.length>8||a.some(x=>!member(x))||new Set(a.map(x=>x.productId)).size!==a.length)throw Error()}
   const nameRows=nameQuery?responses[0].body.data.candidates:[],skuRows=skuQuery?responses[responses.length-1].body.data.candidates:[];
   const keyed=x=>JSON.stringify([x.productId,x.variantId]);let a;
   if(!quickQuery&&nameQuery&&skuQuery){const matches=new Set(skuRows.map(keyed));a=nameRows.filter(x=>matches.has(keyed(x)))}
   else {const seen=new Set();a=[...nameRows,...skuRows].filter(x=>{const key=keyed(x);if(seen.has(key))return false;seen.add(key);return true})}
   // Explicit selection is required: the current sources are partial and a
   // matching SKU does not establish barcode or supplier-code completeness.
   label.textContent=a.length?'Review matching items.':'No verified match returned.';
   results.textContent=a.length?'Select the correct item. Results may be incomplete; UPC and supplier-code coverage is not yet available.':'No match was returned. Search coverage is incomplete, including UPC and supplier codes; check the catalog before creating.';
   if(a.length){const body=table(results,['Item','SKU / code','']);for(const x of a){const tr=body.insertRow();cell(tr,x.name);cell(tr,typeof x.sku==='string'?x.sku:'—');button(cell(tr,''),'Use',()=>chooseProduct(x,active,n))}}
   dialog.showModal();
  }catch{if(c===active&&n===pe)label.textContent='Unified catalog search unavailable; no item added.'}
  finally{if(c===active&&n===pe){busy=false;update()}}
 }
 quickAdd.onclick=()=>search({query:quick.value.trim()});findProduct.onclick=()=>search({name:nameInput.value.trim(),identifier:codeInput.value.trim()});
 for(const [input,trigger] of [[quick,quickAdd],[nameInput,findProduct],[codeInput,findProduct]]){input.oninput=clearProduct;input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)trigger.click()}}}
 openEditor.onclick=()=>{editor.hidden=!editor.hidden;if(!editor.hidden)nameInput.focus()};
 function openCreate(){if(!c||!customerId||busy)return;closeMatches();createBox.hidden=false;const f=el('scanner-create-form');if(lastQuery?.name&&!f.elements.namedItem('name').value)f.elements.namedItem('name').value=lastQuery.name;f.elements.namedItem('name').focus()}
 newProduct.onclick=openCreate;el('hc-order-create-from-match').onclick=openCreate;el('hc-order-close-matches').onclick=closeMatches;el('hc-order-close-create').onclick=()=>{createBox.hidden=true;quick.focus()};
 el('alphaClearOrder').addEventListener('click',clear);for(const tab of root.querySelectorAll('[data-tab]'))tab.addEventListener('click',()=>{if(tab.dataset.tab!=='specialOrderEntry')clearProduct()});
 window.addEventListener('hc:customer-created',e=>{if(!c||lines.length||!id(e.detail?.customerId))return;clearCustomer();void chooseCustomer(e.detail.customerId,c,ce)});
 window.addEventListener('hc:product-created',e=>{if(!c||e.detail?.tool!=='orders'||!id(e.detail.productId)||!customerId)return;clearProduct();createBox.hidden=true;const active=c,n=pe;label.textContent='Product creation verified. Select it to add to this order.';results.textContent='Use the newly created item only if it belongs on this order.';button(results,'Use created item',()=>chooseProduct({productId:e.detail.productId,variantId:null,name:'Created product'},active,n));dialog.showModal()});
 window.addEventListener('hc:tool-session-ready',e=>{
  if(e.detail.tool!=='orders')return;saveMount?.dispose();saveMount=null;c=e.detail;update();c.onSessionInvalidated(stop);
  const ports=c.orderEntry;
  if(ports&&['dispatch','newRequestId','assertNoUnresolved'].every(k=>typeof ports[k]==='function')){
   saveMount=mountSave({root,dispatch:ports.dispatch,newRequestId:ports.newRequestId,assertNoUnresolved:ports.assertNoUnresolved,subscribeInvalidation:c.onSessionInvalidated,
    getDraft:()=>({customerId,notes:orderNotes.value,items:lines.map(x=>({productId:x.productId,variantId:x.variantId,quantity:x.quantity,notes:x.notes,orderKind:x.status==='PREORDER'?'INDIVIDUAL_PREORDER':'SPECIAL_ORDER'}))}),clearDraft:clear});
  }
 });stop();
}
