// Feature-only draft/lookup controller. No credentials, storage, endpoints or effects.
// Mount only in a host-approved isolated page that never executes the legacy client.
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=256;
const utc=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const targetKey=x=>JSON.stringify([x.productId,x.variantId]);
const rankedFields=Object.freeze(['name','description','supplierDescription','brand','manufacturer','identifier']);
const errors={401:'Sign in again to continue.',403:'Access denied.',502:'Invalid shared response.',503:'Shared service unavailable.'};
export function createSpecialOrdersDraft({dispatch,scopeRevision,learnRevisionFromRead=false,allowCatalogWithoutCustomer=false}={}){
 if(typeof dispatch!=='function'||typeof learnRevisionFromRead!=='boolean'||typeof allowCatalogWithoutCustomer!=='boolean'||!(text(scopeRevision)||learnRevisionFromRead&&scopeRevision===null))throw TypeError('Approved shared dispatch and revision required');
 let customer=null,product=null,detail=null,customers=[],products=[],items=[],generation=0,customerSeq=0,productSeq=0;
 const copy=x=>JSON.parse(JSON.stringify(x));
 const state=()=>copy({customer,product,detail,customers,products,items});
 function clear(){generation++;customerSeq++;productSeq++;customer=product=detail=null;customers=[];products=[];items=[];}
 async function read(operation,input){
  const r=await dispatch({operation,method:'GET',input});
  if(r?.status!==200)throw Object.assign(Error(errors[r?.status]||'Shared lookup failed.'),{status:r?.status});
  const b=r.body;
  if(!b||!text(b.revision)||!utc(b.observedAt)||!['COMPLETE','INCOMPLETE'].includes(b.coverage))throw Error('Invalid shared response.');
  if(scopeRevision===null&&learnRevisionFromRead)scopeRevision=b.revision;
  if(b.revision!==scopeRevision){clear();throw Object.assign(Error('Order access changed. Sign in again.'),{status:401});}
  return b;
 }
 async function searchCustomer(q){
  if(items.length)throw Error('Clear the staged order before changing customer.');
  customer=product=detail=null;customers=[];products=[];productSeq++;const g=generation,s=++customerSeq;
  if(!text(q))throw Error('Enter a customer search.');
  let b;try{b=await read('customerSearch',{q})}catch(e){if(e.status===401){clear();throw e;}if(g!==generation||s!==customerSeq)return {status:'STALE'};throw e;}
  if(g!==generation||s!==customerSeq)return {status:'STALE'};
  if(b.coverage!=='COMPLETE')return {status:'INCOMPLETE'};
  if(!Array.isArray(b.value)||b.value.some(x=>!id(x?.customerId)||!text(x.name))||new Set(b.value.map(x=>x.customerId)).size!==b.value.length)throw Error('Invalid customer results.');
  customers=b.value.map(x=>({customerId:x.customerId,name:x.name}));
  return {status:customers.length?'RESULTS':'NO_MATCH',rows:copy(customers)};
 }
 function chooseCustomer(customerId){
  if(items.length)throw Error('Clear the staged order before changing customer.');
  const row=customers.find(x=>x.customerId===customerId);
  if(!row)throw Error('Choose a customer from the current results.');
  customer=row;customers=[];customerSeq++;product=detail=null;products=[];productSeq++;return state();
 }
 async function searchProduct(q,kind='NAME',relationshipId=''){
  if(!customer&&!allowCatalogWithoutCustomer)throw Error('Choose a customer first.');
  product=detail=null;products=[];const g=generation,s=++productSeq;
  if(!text(q)||q.length>200)throw Error('Enter a product name or identifier.');
  const current=()=>g===generation&&s===productSeq;
  const ranked=kind==='RANKED';
  let search=kind==='NAME'||ranked, combined=kind==='AUTO',b;
  const input=search?{q,...(ranked?{matchFields:[...rankedFields]}:{})}:{value:q,...(['ANY','AUTO'].includes(kind)?{}:{kind}),...(relationshipId&&kind==='SUPPLIER_SKU'?{supplierId:relationshipId}:{}),...(relationshipId&&kind==='MANUFACTURER_PART'?{manufacturerId:relationshipId}:{})};
  if(relationshipId&&(!['SUPPLIER_SKU','MANUFACTURER_PART'].includes(kind)||!id(relationshipId)))throw Error('Enter a valid relationship ID.');
  const valid=(b,search)=>{
    const v=b.value;
    if(!v||v.complete!==(b.coverage==='COMPLETE')||!Array.isArray(v.candidates)||!(search?['CANDIDATES','AMBIGUOUS','NO_MATCH','INCOMPLETE','UNAVAILABLE']:['EXACT_UNIQUE','AMBIGUOUS','NO_MATCH','INCOMPLETE','UNAVAILABLE']).includes(v.status)||v.candidates.some(x=>!id(x?.productId)||!(x.variantId===null||id(x.variantId))||!text(x.name))||new Set(v.candidates.map(targetKey)).size!==v.candidates.length||(v.status==='NO_MATCH'&&(!v.complete||v.candidates.length!==0))||(v.status==='AMBIGUOUS'&&v.candidates.length<2)||(v.status==='EXACT_UNIQUE'&&(!v.complete||v.candidates.length!==1))||(v.status==='CANDIDATES'&&(!v.complete||!v.candidates.length))||(['INCOMPLETE','UNAVAILABLE'].includes(v.status)&&v.complete))throw Error('Invalid product results.');
    return v;
  };
  try{
    b=await read(search?'productSearch':'productLookup',input);
    if(!current())return {status:'STALE'};
    let v=valid(b,search);
    // Only an explicitly complete exact no-match permits automatic ranked
    // search. Denial/unavailability/incomplete exact evidence never falls back.
    if(combined&&v.status==='NO_MATCH'){
      search=true;b=await read('productSearch',{q,matchFields:[...rankedFields]});
      if(!current())return {status:'STALE'};
      v=valid(b,true);
    }
    // Truncated ranked suggestions are not proof of absence or uniqueness.
    // They can be shown as partial candidates, but only the independent
    // exact selection read can make a chosen target stageable.
    const partial=(combined||ranked)&&search&&v.status==='INCOMPLETE'&&b.coverage==='INCOMPLETE';
    if(!partial&&(b.coverage!=='COMPLETE'||['INCOMPLETE','UNAVAILABLE'].includes(v.status)))return {status:'INCOMPLETE'};
    products=v.candidates.filter(x=>x.active===true).map(x=>({productId:x.productId,variantId:x.variantId,name:x.name}));
    return partial?(products.length?{status:'PARTIAL_RESULTS',rows:copy(products)}:{status:'INCOMPLETE'}):{status:products.length?'RESULTS':'NO_MATCH',rows:copy(products)};
  }catch(e){if(e.status===401){clear();throw e;}if(!current())return {status:'STALE'};throw e;}
 }
 async function chooseProduct(productId,variantId){
  const row=products.find(x=>x.productId===productId&&x.variantId===variantId);
  if((!customer&&!allowCatalogWithoutCustomer)||!row)throw Error('Choose a product from the current results.');
  product=detail=null;products=[];const g=generation,s=++productSeq;
  let b;try{b=await read('productSelection',{productId,variantId})}catch(e){if(e.status===401){clear();throw e;}if(g!==generation||s!==productSeq)return null;throw e;}
  if(g!==generation||s!==productSeq)return null;
  const v=b.value,verified=v?.candidates?.[0];
  if(b.coverage!=='COMPLETE'||v?.complete!==true||!['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(v.status)||!Array.isArray(v.candidates)||v.candidates.length!==1||verified.productId!==productId||verified.variantId!==variantId||verified.active!==true||!text(verified.name))throw Error('Product selection could not be verified. Search again.');
  product={productId,variantId,name:verified.name};return state();
 }
 async function loadProductDetail(){
  if((!customer&&!allowCatalogWithoutCustomer)||!product)throw Error('Choose a verified product first.');
  const {productId,variantId}=product,g=generation,s=++productSeq;detail=null;
  let b;try{b=await read('productDetail',{productId,variantId})}catch(e){if(e.status===401){clear();throw e;}if(g!==generation||s!==productSeq)return null;throw e;}
  if(g!==generation||s!==productSeq)return null;
  const v=b.value;if(!v||v.productId!==productId||v.variantId!==variantId)throw Error('Invalid product detail.');
  if(b.coverage!=='COMPLETE')return {status:'INCOMPLETE'};
  detail={productId,variantId,name:typeof v.name==='string'?v.name:null,sku:typeof v.sku==='string'?v.sku:null,description:typeof v.description==='string'?v.description:null};return {status:'READY',value:copy(detail)};
 }
 function addItem(quantity,notes='',orderKind){
  if(!customer||!product)throw Error('Choose a customer and product first.');
  if(!Number.isSafeInteger(quantity)||quantity<1||typeof notes!=='string'||notes.length>2000)throw Error('Invalid item quantity or notes.');
  if(orderKind!==undefined&&!['SPECIAL_ORDER','INDIVIDUAL_PREORDER'].includes(orderKind))throw Error('Choose a supported order type.');
  items.push({...product,quantity,notes,...(orderKind===undefined?{}:{orderKind})});product=detail=null;products=[];productSeq++;return state();
 }
 function updateQuantity(index,quantity){if(!Number.isInteger(index)||!items[index]||!Number.isSafeInteger(quantity)||quantity<1)throw Error('Invalid item quantity.');items[index].quantity=quantity;return state();}
 function removeItem(index){if(!Number.isInteger(index)||!items[index])throw Error('Unknown staged item.');items.splice(index,1);return state();}
 function clearProductSelection(){product=detail=null;products=[];productSeq++;return state();}
 return Object.freeze({state,clear,searchCustomer,chooseCustomer,searchProduct,chooseProduct,loadProductDetail,addItem,updateQuantity,removeItem,clearProductSelection,getScopeRevision:()=>scopeRevision});
}

// Reuse existing form controls; all legacy inline handlers inside the isolated
// form are removed before activation. Host owns page selection and sign-out.
export function mountSpecialOrdersAlpha({root,dispatch,scopeRevision,notify=()=>{},allowIndividualPreorderDraft=false,learnRevisionFromRead=false,allowCatalogWithoutCustomer=false}={}){
 if(!root||typeof root.querySelector!=='function'||typeof root.querySelectorAll!=='function')throw TypeError('Isolated order form required');
 const names=['customerSearch','customerResults','selectedCustomer','newProductSearch','newProductResults','selectedProduct','itemEditor','orderQty','newNotes','stagedItems','orderNotes','customerProfile','customerSummary','alphaFindCustomer','alphaFindProduct','alphaOpenItem','addItemButton','alphaClearOrder','alphaSaveOrder','alphaAddMore','manualItemName','alphaLookupKind','alphaLookupMode','alphaRelationshipId','alphaRelationshipLabel','alphaDetailPanel','alphaProductDetail','alphaProductDetailResult'];
 const el=Object.fromEntries(names.map(n=>[n,root.querySelector('#'+n)]));
 if(names.some(n=>!el[n]))throw Error('Order form contract unavailable');
 const draft=createSpecialOrdersDraft({dispatch,scopeRevision,learnRevisionFromRead,allowCatalogWithoutCustomer}),doc=root.ownerDocument;
 const typeSelect=allowIndividualPreorderDraft===true?root.querySelector('#newStatus'):null;
 if(allowIndividualPreorderDraft===true&&!typeSelect)throw Error('Order type control missing');
 const legacyQuickAdd=root.querySelector('#legacyQuickAddPanel');if(legacyQuickAdd)legacyQuickAdd.style.display='none';
 let disposed=false,renderGeneration=0;
 const controls=Array.from(root.querySelectorAll('button,input,select,textarea'));
 for(const node of [root,...root.querySelectorAll('*')])for(const a of Array.from(node.attributes||[]))if(/^on/i.test(a.name))node.removeAttribute(a.name);
 for(const c of controls)c.disabled=true;
 for(const n of ['customerSearch','alphaFindCustomer','newProductSearch','alphaFindProduct','alphaOpenItem','alphaAddMore','orderQty','newNotes','addItemButton','alphaClearOrder','orderNotes','alphaLookupKind','alphaRelationshipId','alphaProductDetail'])el[n].disabled=false;
 el.customerSearch.placeholder='Customer name, phone, or email';el.newProductSearch.placeholder='SKU, UPC, custom barcode or product name';el.alphaLookupMode.hidden=false;el.alphaLookupKind.value='AUTO';el.alphaSaveOrder.disabled=true;
 el.alphaSaveOrder.title='Persistent shared order service not commissioned';
 if(typeSelect){for(const option of Array.from(typeSelect.options)){if(!['OOS','PREORDER'].includes(option.value))option.remove();else option.textContent=option.value==='OOS'?'Special order':'Individual preorder';}typeSelect.disabled=false;typeSelect.value='OOS';typeSelect.setAttribute('aria-label','Order type');}
 el.alphaDetailPanel.hidden=false;
 function syncMode(){const scoped=['SUPPLIER_SKU','MANUFACTURER_PART'].includes(el.alphaLookupKind.value);el.alphaRelationshipLabel.hidden=!scoped;el.alphaRelationshipId.disabled=!scoped;if(!scoped)el.alphaRelationshipId.value='';}
 function message(s){if(!disposed)notify(s);}
 function make(tag,s){const n=doc.createElement(tag);if(s!==undefined)n.textContent=s;return n;}
 function render(){
  const s=draft.state();el.selectedCustomer.textContent=s.customer?.name||'No customer selected';el.customerSummary.textContent=s.customer?.name||'';el.customerProfile.style.display=s.customer?'block':'none';el.selectedProduct.textContent=s.product?.name||'No product selected';el.manualItemName.value=s.product?.name||'';el.alphaProductDetail.disabled=!s.product;el.alphaProductDetailResult.textContent=s.detail?[s.detail.name,s.detail.sku,s.detail.description].filter(Boolean).join(' — '):'';
  el.stagedItems.replaceChildren();
  if(!s.items.length)el.stagedItems.append(make('p','No items added yet.'));
  else for(const [i,x] of s.items.entries()){
   const line=make('div');line.className='toolbar';line.append(make('span',x.name+' — '+x.productId+(x.variantId===null?'':' / '+x.variantId)+(x.orderKind==='INDIVIDUAL_PREORDER'?' · Individual preorder':'')));
   const q=make('input');q.type='number';q.min='1';q.value=String(x.quantity);q.setAttribute('aria-label','Quantity for '+x.name);q.onchange=()=>{if(disposed)return;try{draft.updateQuantity(i,Number(q.value));render()}catch(e){q.value=String(x.quantity);message(e.message)}};
   const remove=make('button','Remove');remove.type='button';remove.onclick=()=>{if(!disposed){draft.removeItem(i);render()}};line.append(q,remove);el.stagedItems.append(line);
  }
 }
 function results(box,r,choose,describe){
  box.replaceChildren();if(r.status==='STALE')return;
  if(r.status!=='RESULTS'&&r.status!=='PARTIAL_RESULTS'){box.append(make('p',r.status==='INCOMPLETE'?'Incomplete results; no selection permitted.':'No selectable matches.'));return;}
  if(r.status==='PARTIAL_RESULTS')box.append(make('p','Partial ranked suggestions — choose a candidate for independent verification, or refine the search.'));
  for(const x of r.rows){const b=make('button',describe(x));b.type='button';b.onclick=async()=>{if(disposed)return;const k=++renderGeneration;box.replaceChildren();try{const pending=choose(x);render();await pending;if(!disposed&&k===renderGeneration)render()}catch(e){if(!disposed&&k===renderGeneration){message(e.message);if(e.status===401)dispose();}}};box.append(b)}
 }
 const bind=(node,type,fn)=>{node.addEventListener(type,fn);listeners.push([node,type,fn]);};const listeners=[];
 const customerSearch=async()=>{const k=++renderGeneration;el.customerResults.replaceChildren();el.newProductResults.replaceChildren();try{const pending=draft.searchCustomer(el.customerSearch.value.trim());render();const r=await pending;if(!disposed&&k===renderGeneration)results(el.customerResults,r,x=>draft.chooseCustomer(x.customerId),x=>x.name+' — '+x.customerId)}catch(e){if(e.status===401){message(e.message);dispose();}else if(k===renderGeneration)message(e.message)}};
 const productSearch=async()=>{const k=++renderGeneration;el.newProductResults.replaceChildren();try{const pending=draft.searchProduct(el.newProductSearch.value.trim(),el.alphaLookupKind.value,el.alphaRelationshipId.value.trim());render();const r=await pending;if(!disposed&&k===renderGeneration)results(el.newProductResults,r,x=>draft.chooseProduct(x.productId,x.variantId),x=>x.name+' — '+x.productId+(x.variantId===null?'':' / '+x.variantId))}catch(e){if(e.status===401){message(e.message);dispose();}else if(k===renderGeneration)message(e.message)}};
 const open=()=>{if(!draft.state().customer&&!allowCatalogWithoutCustomer)return message('Choose a customer first.');el.itemEditor.style.display='block';el.newProductSearch.focus();};
 const clear=()=>{renderGeneration++;draft.clear();for(const n of ['customerSearch','newProductSearch','orderNotes','newNotes'])el[n].value='';el.orderQty.value='1';if(typeSelect)typeSelect.value='OOS';el.alphaLookupKind.value='AUTO';el.alphaRelationshipId.value='';syncMode();el.customerResults.replaceChildren();el.newProductResults.replaceChildren();el.itemEditor.style.display='none';render();};
 bind(el.alphaLookupKind,'change',syncMode);
 bind(el.alphaProductDetail,'click',async()=>{const k=++renderGeneration;try{const pending=draft.loadProductDetail();render();const result=await pending;if(!disposed&&k===renderGeneration){render();if(result?.status==='INCOMPLETE')message('Product detail incomplete.');}}catch(e){if(!disposed&&k===renderGeneration){message(e.message);if(e.status===401)dispose();}}});
 bind(el.alphaFindCustomer,'click',customerSearch);bind(el.alphaFindProduct,'click',productSearch);
 bind(el.customerSearch,'keydown',e=>{if(e.key==='Enter'){e.preventDefault();return customerSearch()}});bind(el.newProductSearch,'keydown',e=>{if(e.key==='Enter'){e.preventDefault();return productSearch()}});
 bind(el.alphaOpenItem,'click',open);bind(el.alphaAddMore,'click',open);bind(el.alphaClearOrder,'click',clear);
 bind(el.addItemButton,'click',()=>{try{draft.addItem(Number(el.orderQty.value),el.newNotes.value,typeSelect?(typeSelect.value==='PREORDER'?'INDIVIDUAL_PREORDER':'SPECIAL_ORDER'):undefined);el.orderQty.value='1';el.newNotes.value='';el.newProductResults.replaceChildren();render();message('Item staged.')}catch(e){message(e.message)}});
 clear();message('Shared lookup ready; persistent order saving is not commissioned.');
 function dispose(){if(disposed)return;clear();disposed=true;for(const [n,t,f] of listeners)n.removeEventListener(t,f);for(const c of controls)c.disabled=true;}
 // The operational review panel consumes exact selected identities, not
 // the display labels or browser-supplied local database IDs.
 function getEntryDraft(){
  if(disposed)throw Error('Order access ended.');
  const s=draft.state();
  if(!s.customer||!s.items.length)throw Error('Select a customer and add at least one item.');
  return {customerId:s.customer.customerId,notes:el.orderNotes.value,items:s.items.map(i=>({productId:i.productId,variantId:i.variantId,quantity:i.quantity,notes:i.notes,orderKind:i.orderKind??'SPECIAL_ORDER'}))};
 }
 function getSelectedProduct(){if(disposed)return null;return draft.state().product;}
 function resetSelectedProduct(){if(disposed)return;renderGeneration++;draft.clearProductSelection();el.newProductSearch.value='';el.newProductResults.replaceChildren();render();}
 return Object.freeze({clear,dispose,getEntryDraft,getSelectedProduct,resetSelectedProduct,getScopeRevision:()=>draft.getScopeRevision()});
}
