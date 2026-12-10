// Native workflow adapters owned by each tool, not shared navigation.
// Only explicit current session events enable controls; no PIN or actor handling.
const scanner=String.raw`(()=>{const root=document.querySelector('.scanner-operational');if(!root)return;const find=id=>document.getElementById(id),mode=find('lookup-mode'),kind=find('scan-kind'),code=find('scan-identifier'),button=find('scan-find'),table=root.querySelector('#lookup tbody'),notice=root.querySelector('.notice'),selected=root.querySelector('#lookup .workspace>div:nth-child(2)');let active=null,epoch=0;
const clear=()=>{table.replaceChildren();const tr=table.insertRow(),td=tr.insertCell();td.colSpan=4;td.textContent='No results loaded.';selected.querySelector('p').textContent='No product selected.';for(const x of selected.querySelectorAll('input'))x.value=''};
const stop=()=>{epoch++;active=null;[kind,code,button].forEach(x=>x.disabled=true);code.value='';clear();mode.textContent='Sign in for catalog access';notice.textContent='Product lookup requires assigned access. Other scanner workflows are not yet connected.'};
kind.replaceChildren(...['SKU','UPC','EAN','ISBN','CUSTOM','ITF','JAN','NAME'].map(k=>new Option(k==='NAME'?'Product name':k,k)));
async function search(){if(!active||!code.value.trim())return;const c=active,n=++epoch;clear();mode.textContent='Searching catalog…';try{const r=await c.get('/api/hc/v1/catalog/'+(kind.value==='NAME'?'search?'+new URLSearchParams({q:code.value.trim(),limit:'100'}):'lookup?'+new URLSearchParams({kind:kind.value,value:code.value.trim()})));if(n!==epoch)return;const d=r.body?.data;if(r.status!==200||r.body.version!=='hc.alpha.read/1'||!Array.isArray(d?.candidates))throw Error();mode.textContent=d.candidates.length?'Select the correct product. Results may be incomplete.':'No verified candidate returned; coverage may be incomplete.';table.replaceChildren();for(const p of d.candidates){const tr=table.insertRow(),cell=tr.insertCell(),b=document.createElement('button');b.type='button';b.textContent=p.name;cell.append(b);for(const v of [p.productId,p.variantId??'Standard',p.active===undefined?'Unknown':p.active?'Active':'Inactive'])tr.insertCell().textContent=v;b.onclick=async()=>{const e=++epoch;try{const v=await c.get('/api/hc/v1/products/'+encodeURIComponent(p.productId)+'?variantId='+encodeURIComponent(p.variantId??''));if(e!==epoch)return;const d=v.body?.data;if(v.status!==200||d?.productId!==p.productId||d.variantId!==p.variantId)throw Error();selected.querySelector('p').textContent=d.name;const inputs=selected.querySelectorAll('input');inputs[0].value=d.sku??'';inputs[1].value=d.retail?.amount??'';mode.textContent='Verified product detail.'}catch{if(e===epoch)mode.textContent='Product detail unavailable.'}}}}catch{if(n===epoch)mode.textContent='Catalog request unavailable.'}}
button.onclick=search;code.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)void search()}});
window.addEventListener('hc:tool-session-ready',e=>{if(e.detail.tool!=='scanner')return;active=e.detail;[kind,code,button].forEach(x=>x.disabled=false);code.placeholder='Scan or enter exact identifier';mode.textContent='Catalog connected · Identifier or product name';notice.textContent='Live product lookup is available. Product creation is available in the native Create product section; supplier document and purchase order workflows are still being integrated.';active.onSessionInvalidated(stop)});stop()})();`;
const orders=String.raw`(()=>{const root=document.getElementById('orders-app'),open=document.getElementById('hc-new-customer'),panel=document.getElementById('hc-customer-create'),form=panel?.querySelector('form'),status=panel?.querySelector('[role=status]'),check=panel?.querySelector('[data-check]');if(!root||!open||!form||!status||!check)return;let active=null,busy=false,pending=null,storageOk=true;const key='hc-alpha-pending-orders',uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);try{pending=sessionStorage.getItem(key);if(pending!==null&&!uuid(pending))storageOk=false}catch{storageOk=false}const controls=[...form.elements];const update=()=>{open.disabled=!active;controls.forEach(x=>x.disabled=!active||busy||!!pending||!storageOk);check.disabled=!active||busy||!uuid(pending)||!storageOk};const setPending=v=>{try{if(v)sessionStorage.setItem(key,v);else sessionStorage.removeItem(key);pending=v;update();return true}catch{storageOk=false;status.textContent='Receipt storage unavailable. Do not resubmit.';update();return false}};const stop=()=>{active=null;form.reset();panel.hidden=true;update();root.querySelector('.notice').textContent='Sign in for customer creation. Order records and order saving are not yet connected.'};const result=r=>{if(!active)return;const b=r.body;if(r.status===200&&b?.retryAllowed===false&&b.state==='verified'&&b.result?.requestId===pending&&uuid(b.result.providerId)&&/^alpha2-[a-f0-9]{64}$/.test(b.result.revision??'')){status.textContent='Customer created and verified. Customer ID: '+b.result.providerId;form.reset();setPending(null);window.dispatchEvent(new CustomEvent('hc:customer-created',{detail:{customerId:b.result.providerId}}))}else if(r.status===200&&b?.retryAllowed===false&&['conflict','revision_conflict'].includes(b.state)){status.textContent='Not applied. Review the customer before retrying.';setPending(null)}else status.textContent='Outcome unconfirmed. Check the original receipt; do not submit again. Request ID: '+pending};open.onclick=()=>{panel.hidden=false;status.textContent=pending?'Check the previous receipt: '+pending:'Create a real Lightspeed customer.'};form.onsubmit=async e=>{e.preventDefault();if(!active||busy||pending||!storageOk)return;const c=active;const val=n=>form.elements.namedItem(n).value.trim();const input={first_name:val('first_name'),last_name:val('last_name'),email:val('email')||null,phone:val('phone')||null};if(!input.first_name||!input.last_name)return;if(!window.confirm('Create this real Lightspeed customer?')||active!==c)return;if(!setPending(crypto.randomUUID()))return;busy=true;update();status.textContent='Saving customer…';try{const r=await c.mutate({operation:'customer.create',requestId:pending,input});if(active===c)result(r)}catch{if(active===c)status.textContent='Outcome unconfirmed. Check the original receipt.'}finally{busy=false;update()}};check.onclick=async()=>{if(!active||busy||!pending)return;const c=active;busy=true;update();try{const r=await c.mutationStatus(pending);if(active===c)result(r)}catch{if(active===c)status.textContent='Receipt unavailable. Do not submit again.'}finally{busy=false;update()}};window.addEventListener('hc:tool-session-ready',e=>{if(e.detail.tool!=='orders')return;active=e.detail;update();root.querySelector('.notice').textContent='Customer and product lookup/creation are connected. Order saving is not yet connected.';active.onSessionInvalidated(stop)});stop()})();`;
export function connectNativeWorkflow(file,html){
 if(file==='scanner.html'){const mark='<section id="capture">';if(html.split(mark).length!==2)throw Error('SCANNER_CREATE_SEAM_CHANGED');return html.replace(mark,scannerCreateForm+mark).replace('</body>', '<script>'+scanner+'\n'+scannerProductIntent.toString()+'\n('+connectScannerCreate.toString()+')();</script></body>');}
 if(file==='orders.html'){
  const old='<button type="button" disabled>New customer</button></div><div id="customerResults">';
  if(html.split(old).length!==2)throw Error('ORDERS_CUSTOMER_SEAM_CHANGED');
  const item='<button type="button" disabled>New item</button></div><h3>3. Review order</h3>';
  if(html.split(item).length!==2)throw Error('ORDERS_PRODUCT_SEAM_CHANGED');
  html=html.replace(item,'<button type="button" disabled id="hc-order-new-product">New item</button></div><div id="hc-order-create-product" hidden>'+scannerCreateForm+'</div><h3>3. Review order</h3>');
  return html.replace(old,'<button type="button" disabled id="hc-new-customer">New customer</button></div><div id="hc-customer-create" hidden><h3>Create customer</h3><form autocomplete="off"><div class="toolbar"><label class="field">First name<input name="first_name" required maxlength="128" disabled></label><label class="field">Last name<input name="last_name" required maxlength="128" disabled></label><label class="field">Email (optional)<input name="email" type="email" maxlength="256" disabled></label><label class="field">Phone (optional)<input name="phone" maxlength="64" disabled></label><button type="submit" disabled>Create customer</button></div></form><button type="button" data-check disabled>Check saved receipt</button><p role="status"></p></div><div id="customerResults">').replace('</body>','<script>'+orders+'\n'+scannerProductIntent.toString()+'\n('+connectScannerCreate.toString()+')(\'orders\');\n('+connectOrdersSelection.toString()+')();</script></body>');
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

export function connectOrdersSelection(){
 const root=document.getElementById('orders-app'),el=id=>document.getElementById(id);
 const customerSearch=el('customerSearch'),findCustomer=el('alphaFindCustomer'),customerResults=el('customerResults'),customerLabel=el('selectedCustomer'),profile=el('customerProfile'),summary=el('customerSummary');
 const productSearch=el('newProductSearch'),findProduct=el('alphaFindProduct'),kind=el('alphaLookupKind'),productResults=el('newProductResults'),productLabel=el('selectedProduct'),productDetail=el('alphaProductDetailResult'),newProduct=el('hc-order-new-product'),createBox=el('hc-order-create-product'),clearDraft=el('alphaClearOrder');
 if(!root||[customerSearch,findCustomer,customerResults,customerLabel,profile,summary,productSearch,findProduct,kind,productResults,productLabel,productDetail,newProduct,createBox,clearDraft].some(x=>!x))return;
 let c=null,customerEpoch=0,productEpoch=0;
 const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
 const valid=r=>r.status===200&&r.body?.version==='hc.alpha.read/1'&&r.body.readOnly===true&&r.body.revision==='hc-live-catalog-2026-10-v1'&&typeof r.body.complete==='boolean';
 const customer=x=>x&&id(x.customerId)&&Object.keys(x).every(k=>k==='customerId'||['first_name','last_name','email','phone','mobile'].includes(k)&&typeof x[k]==='string'&&x[k].length<=256);
 const member=x=>x&&id(x.productId)&&(x.variantId===null||x.variantId===x.productId)&&typeof x.name==='string'&&x.name.length>0&&x.name.length<=256;
 const name=x=>[x.first_name,x.last_name].filter(Boolean).join(' ')||x.customerId;
 const button=(parent,label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;parent.append(b)};
 function clearCustomer(){customerEpoch++;customerResults.replaceChildren();customerLabel.textContent='No customer selected';summary.replaceChildren();profile.hidden=true}
 function clearProduct(){productEpoch++;productResults.replaceChildren();productLabel.textContent='No product selected';productDetail.textContent=''}
 function clear(){clearCustomer();clearProduct();customerSearch.value=productSearch.value='';createBox.hidden=true}
 function update(){for(const x of [customerSearch,findCustomer,productSearch,findProduct,kind,newProduct])x.disabled=!c}
 function stop(){c=null;clear();update()}
 async function chooseCustomer(customerId,expected,epoch){
  if(!c||c!==expected||epoch!==customerEpoch||!id(customerId))return;
  const n=++customerEpoch;customerLabel.textContent='Verifying selected customer…';summary.replaceChildren();profile.hidden=true;
  try{const r=await expected.get('/api/hc/v1/customers/'+encodeURIComponent(customerId));if(c!==expected||n!==customerEpoch)return;const d=r.body?.data;if(!valid(r)||!r.body.complete||!customer(d)||d.customerId!==customerId)throw Error();
   customerLabel.textContent=name(d)+' · '+d.customerId;summary.textContent=[d.email,d.phone,d.mobile].filter(Boolean).join(' · ');profile.hidden=false;
  }catch{if(c===expected&&n===customerEpoch)customerLabel.textContent='Customer detail unavailable; no customer selected.'}
 }
 findCustomer.onclick=async()=>{if(!c)return;const q=customerSearch.value.trim();clearCustomer();if(q.length<2||q.length>256){customerResults.textContent='Enter at least two characters.';return}const active=c,n=customerEpoch;customerResults.textContent='Searching customers…';
  try{const r=await active.get('/api/hc/v1/customers/search?'+new URLSearchParams({q}));if(c!==active||n!==customerEpoch)return;const a=r.body?.data;if(!valid(r)||r.body.complete||!Array.isArray(a)||a.length>20||a.some(x=>!customer(x))||new Set(a.map(x=>x.customerId)).size!==a.length)throw Error();
   customerResults.textContent=a.length?'Select the exact customer. Search coverage may be incomplete.':'No candidate returned; this does not prove that the customer does not exist.';
   for(const x of a)button(customerResults,[name(x),x.email,x.phone??x.mobile,x.customerId].filter(Boolean).join(' · '),()=>chooseCustomer(x.customerId,active,n));
  }catch{if(c===active&&n===customerEpoch)customerResults.textContent='Customer search unavailable.'}
 };
 customerSearch.oninput=clearCustomer;customerSearch.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)findCustomer.click()}};
 async function chooseProduct(t,expected,epoch){
  if(!c||c!==expected||epoch!==productEpoch||!member(t))return;const n=++productEpoch;
  productLabel.textContent='Verifying selected product…';productDetail.textContent='';
  try{const params=new URLSearchParams({productId:t.productId,variantId:t.variantId??''}),s=await expected.get('/api/hc/v1/catalog/selection?'+params);
   if(c!==expected||n!==productEpoch)return;const a=s.body?.data;if(!valid(s)||!s.body.complete||a?.status!=='VERIFIED_SELECTION'||a.candidates?.length!==1||a.candidates[0].productId!==t.productId||a.candidates[0].variantId!==t.variantId)throw Error();
   const r=await expected.get('/api/hc/v1/products/'+encodeURIComponent(t.productId)+'?'+new URLSearchParams({variantId:t.variantId??''}));
   if(c!==expected||n!==productEpoch)return;const d=r.body?.data;if(!valid(r)||!member(d)||d.productId!==t.productId||d.variantId!==t.variantId)throw Error();
   productLabel.textContent=d.name+' · '+d.productId+(d.variantId?' · Variant':'');productDetail.textContent=[d.sku===undefined?'SKU not supplied':'SKU: '+d.sku,d.retail?'Retail: '+d.retail.currency+' '+d.retail.amount:'Retail not supplied','Order save is not yet connected.'].join(' · ');
  }catch{if(c===expected&&n===productEpoch)productLabel.textContent='Product detail unavailable; no item selected.'}
 }
 kind.replaceChildren(...['SKU','CUSTOM','UPC','EAN','ISBN','ITF','JAN','NAME'].map(k=>new Option(k==='NAME'?'Product name':k,k)));
 findProduct.onclick=async()=>{if(!c)return;const limit=kind.value==='NAME'?100:8;const value=productSearch.value.trim();clearProduct();if(!value||value.length>256){productResults.textContent='Enter an identifier or product name.';return}const active=c,n=productEpoch;productResults.textContent='Searching catalog…';
  try{const r=await active.get('/api/hc/v1/catalog/'+(kind.value==='NAME'?'search?'+new URLSearchParams({q:value,limit:'100'}):'lookup?'+new URLSearchParams({kind:kind.value,value})));if(c!==active||n!==productEpoch)return;const a=r.body?.data?.candidates;if(!valid(r)||!Array.isArray(a)||a.length>limit||a.some(x=>!member(x))||new Set(a.map(x=>x.productId)).size!==a.length)throw Error();
   productResults.textContent=a.length?'Select the exact item. Results may be incomplete.':'No verified candidate returned; coverage may be incomplete.';
   for(const x of a)button(productResults,x.name+' · '+x.productId,()=>chooseProduct(x,active,n));
  }catch{if(c===active&&n===productEpoch)productResults.textContent='Catalog lookup unavailable.'}
 };
 productSearch.oninput=clearProduct;kind.onchange=clearProduct;productSearch.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)findProduct.click()}};
 newProduct.onclick=()=>{if(c)createBox.hidden=!createBox.hidden};
 clearDraft.addEventListener('click',clear);
 window.addEventListener('hc:customer-created',e=>{if(!c||!id(e.detail?.customerId))return;clearCustomer();void chooseCustomer(e.detail.customerId,c,customerEpoch)});
 window.addEventListener('hc:product-created',e=>{if(!c||e.detail?.tool!=='orders'||!id(e.detail.productId))return;clearProduct();void chooseProduct({productId:e.detail.productId,variantId:null,name:'Created product'},c,productEpoch)});
 window.addEventListener('hc:tool-session-ready',e=>{if(e.detail.tool!=='orders')return;c=e.detail;update();c.onSessionInvalidated(stop)});stop();
}
