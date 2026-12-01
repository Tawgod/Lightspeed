// Feature-only draft/lookup controller. No credentials, storage, endpoints or effects.
// Mount only in a host-approved isolated page that never executes the legacy client.
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=256;
const utc=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const targetKey=x=>JSON.stringify([x.productId,x.variantId]);
const errors={401:'Sign in again to continue.',403:'Access denied.',502:'Invalid shared response.',503:'Shared service unavailable.'};
export function createSpecialOrdersDraft({dispatch,scopeRevision}={}){
 if(typeof dispatch!=='function'||!text(scopeRevision))throw TypeError('Approved shared dispatch and revision required');
 let customer=null,product=null,customers=[],products=[],items=[],generation=0,customerSeq=0,productSeq=0;
 const copy=x=>JSON.parse(JSON.stringify(x));
 const state=()=>copy({customer,product,customers,products,items});
 function clear(){generation++;customerSeq++;productSeq++;customer=product=null;customers=[];products=[];items=[];}
 async function read(operation,input){
  const r=await dispatch({operation,method:'GET',input});
  if(r?.status!==200)throw Object.assign(Error(errors[r?.status]||'Shared lookup failed.'),{status:r?.status});
  const b=r.body;
  if(!b||b.revision!==scopeRevision||!utc(b.observedAt)||!['COMPLETE','INCOMPLETE'].includes(b.coverage))throw Error('Invalid shared response.');
  return b;
 }
 async function searchCustomer(q){
  if(items.length)throw Error('Clear the staged order before changing customer.');
  customer=product=null;customers=[];products=[];productSeq++;const g=generation,s=++customerSeq;
  if(!text(q))throw Error('Enter a customer search.');
  let b;try{b=await read('customerSearch',{q})}catch(e){if(g!==generation||s!==customerSeq)return {status:'STALE'};if(e.status===401)clear();throw e;}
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
  customer=row;customers=[];customerSeq++;product=null;products=[];productSeq++;return state();
 }
 async function searchProduct(q,kind='NAME'){
  if(!customer)throw Error('Choose a customer first.');
  product=null;products=[];const g=generation,s=++productSeq;
  if(!text(q))throw Error('Enter a product name or identifier.');
  const input=kind==='NAME'?{q}:{value:q,...(kind==='ANY'?{}:{kind})};
  let b;try{b=await read(kind==='NAME'?'productSearch':'productLookup',input)}catch(e){if(g!==generation||s!==productSeq)return {status:'STALE'};if(e.status===401)clear();throw e;}
  if(g!==generation||s!==productSeq)return {status:'STALE'};
  const v=b.value;
  if(!v||v.complete!==(b.coverage==='COMPLETE')||!Array.isArray(v.candidates))throw Error('Invalid product results.');
  if(b.coverage!=='COMPLETE'||['INCOMPLETE','UNAVAILABLE'].includes(v.status))return {status:'INCOMPLETE'};
  if(!(kind==='NAME'?['CANDIDATES','AMBIGUOUS','NO_MATCH']:['EXACT_UNIQUE','AMBIGUOUS','NO_MATCH']).includes(v.status)||v.candidates.some(x=>!id(x?.productId)||!(x.variantId===null||id(x.variantId))||!text(x.name))||new Set(v.candidates.map(targetKey)).size!==v.candidates.length||(v.status==='NO_MATCH'&&v.candidates.length!==0)||(v.status==='AMBIGUOUS'&&v.candidates.length<2)||(v.status==='EXACT_UNIQUE'&&v.candidates.length!==1))throw Error('Invalid product results.');
  products=v.candidates.filter(x=>x.active===true).map(x=>({productId:x.productId,variantId:x.variantId,name:x.name}));
  return {status:products.length?'RESULTS':'NO_MATCH',rows:copy(products)};
 }
 async function chooseProduct(productId,variantId){
  const row=products.find(x=>x.productId===productId&&x.variantId===variantId);
  if(!customer||!row)throw Error('Choose a product from the current results.');
  product=null;products=[];const g=generation,s=++productSeq;
  let b;try{b=await read('productSelection',{productId,variantId})}catch(e){if(g!==generation||s!==productSeq)return null;if(e.status===401)clear();throw e;}
  if(g!==generation||s!==productSeq)return null;
  const v=b.value,verified=v?.candidates?.[0];
  if(b.coverage!=='COMPLETE'||v?.complete!==true||!['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(v.status)||!Array.isArray(v.candidates)||v.candidates.length!==1||verified.productId!==productId||verified.variantId!==variantId||verified.active!==true||!text(verified.name))throw Error('Product selection could not be verified. Search again.');
  product={productId,variantId,name:verified.name};return state();
 }
 function addItem(quantity,notes=''){
  if(!customer||!product)throw Error('Choose a customer and product first.');
  if(!Number.isSafeInteger(quantity)||quantity<1||typeof notes!=='string'||notes.length>2000)throw Error('Invalid item quantity or notes.');
  items.push({...product,quantity,notes});product=null;products=[];productSeq++;return state();
 }
 function updateQuantity(index,quantity){if(!Number.isInteger(index)||!items[index]||!Number.isSafeInteger(quantity)||quantity<1)throw Error('Invalid item quantity.');items[index].quantity=quantity;return state();}
 function removeItem(index){if(!Number.isInteger(index)||!items[index])throw Error('Unknown staged item.');items.splice(index,1);return state();}
 return Object.freeze({state,clear,searchCustomer,chooseCustomer,searchProduct,chooseProduct,addItem,updateQuantity,removeItem});
}

// Reuse existing form controls; all legacy inline handlers inside the isolated
// form are removed before activation. Host owns page selection and sign-out.
export function mountSpecialOrdersAlpha({root,dispatch,scopeRevision,notify=()=>{}}={}){
 if(!root||typeof root.querySelector!=='function'||typeof root.querySelectorAll!=='function')throw TypeError('Isolated order form required');
 const names=['customerSearch','customerResults','selectedCustomer','newProductSearch','newProductResults','selectedProduct','itemEditor','orderQty','newNotes','stagedItems','orderNotes','customerProfile','customerSummary','alphaFindCustomer','alphaFindProduct','alphaOpenItem','addItemButton','alphaClearOrder','alphaSaveOrder','alphaAddMore','manualItemName','alphaLookupKind','alphaLookupMode'];
 const el=Object.fromEntries(names.map(n=>[n,root.querySelector('#'+n)]));
 if(names.some(n=>!el[n]))throw Error('Order form contract unavailable');
 const draft=createSpecialOrdersDraft({dispatch,scopeRevision}),doc=root.ownerDocument;
 let disposed=false,renderGeneration=0;
 const controls=Array.from(root.querySelectorAll('button,input,select,textarea'));
 for(const node of [root,...root.querySelectorAll('*')])for(const a of Array.from(node.attributes||[]))if(/^on/i.test(a.name))node.removeAttribute(a.name);
 for(const c of controls)c.disabled=true;
 for(const n of ['customerSearch','alphaFindCustomer','newProductSearch','alphaFindProduct','alphaOpenItem','alphaAddMore','orderQty','newNotes','addItemButton','alphaClearOrder','orderNotes','alphaLookupKind'])el[n].disabled=false;
 el.customerSearch.placeholder='Customer name';el.newProductSearch.placeholder='Product name or identifier';el.alphaLookupMode.hidden=false;el.alphaLookupKind.value='NAME';el.alphaSaveOrder.disabled=true;
 el.alphaSaveOrder.title='Persistent shared order service not commissioned';
 function message(s){if(!disposed)notify(s);}
 function make(tag,s){const n=doc.createElement(tag);if(s!==undefined)n.textContent=s;return n;}
 function render(){
  const s=draft.state();el.selectedCustomer.textContent=s.customer?.name||'No customer selected';el.customerSummary.textContent=s.customer?.name||'';el.customerProfile.style.display=s.customer?'block':'none';el.selectedProduct.textContent=s.product?.name||'No product selected';el.manualItemName.value=s.product?.name||'';
  el.stagedItems.replaceChildren();
  if(!s.items.length)el.stagedItems.append(make('p','No items added yet.'));
  else for(const [i,x] of s.items.entries()){
   const line=make('div');line.className='toolbar';line.append(make('span',x.name+' — '+x.productId+(x.variantId===null?'':' / '+x.variantId)));
   const q=make('input');q.type='number';q.min='1';q.value=String(x.quantity);q.setAttribute('aria-label','Quantity for '+x.name);q.onchange=()=>{if(disposed)return;try{draft.updateQuantity(i,Number(q.value));render()}catch(e){q.value=String(x.quantity);message(e.message)}};
   const remove=make('button','Remove');remove.type='button';remove.onclick=()=>{if(!disposed){draft.removeItem(i);render()}};line.append(q,remove);el.stagedItems.append(line);
  }
 }
 function results(box,r,choose,describe){
  box.replaceChildren();if(r.status==='STALE')return;
  if(r.status!=='RESULTS'){box.append(make('p',r.status==='INCOMPLETE'?'Incomplete results; no selection permitted.':'No selectable matches.'));return;}
  for(const x of r.rows){const b=make('button',describe(x));b.type='button';b.onclick=async()=>{if(disposed)return;const k=++renderGeneration;box.replaceChildren();try{const pending=choose(x);render();await pending;if(!disposed&&k===renderGeneration)render()}catch(e){if(!disposed&&k===renderGeneration){message(e.message);if(e.status===401)dispose();}}};box.append(b)}
 }
 const bind=(node,type,fn)=>{node.addEventListener(type,fn);listeners.push([node,type,fn]);};const listeners=[];
 const customerSearch=async()=>{const k=++renderGeneration;el.customerResults.replaceChildren();el.newProductResults.replaceChildren();try{const pending=draft.searchCustomer(el.customerSearch.value.trim());render();const r=await pending;if(!disposed&&k===renderGeneration)results(el.customerResults,r,x=>draft.chooseCustomer(x.customerId),x=>x.name+' — '+x.customerId)}catch(e){if(k===renderGeneration){if(e.status===401){message(e.message);dispose();}else message(e.message)}}};
 const productSearch=async()=>{const k=++renderGeneration;el.newProductResults.replaceChildren();try{const pending=draft.searchProduct(el.newProductSearch.value.trim(),el.alphaLookupKind.value);render();const r=await pending;if(!disposed&&k===renderGeneration)results(el.newProductResults,r,x=>draft.chooseProduct(x.productId,x.variantId),x=>x.name+' — '+x.productId+(x.variantId===null?'':' / '+x.variantId))}catch(e){if(k===renderGeneration){if(e.status===401){message(e.message);dispose();}else message(e.message)}}};
 const open=()=>{if(!draft.state().customer)return message('Choose a customer first.');el.itemEditor.style.display='block';el.newProductSearch.focus();};
 const clear=()=>{renderGeneration++;draft.clear();for(const n of ['customerSearch','newProductSearch','orderNotes','newNotes'])el[n].value='';el.orderQty.value='1';el.alphaLookupKind.value='NAME';el.customerResults.replaceChildren();el.newProductResults.replaceChildren();el.itemEditor.style.display='none';render();};
 bind(el.alphaFindCustomer,'click',customerSearch);bind(el.alphaFindProduct,'click',productSearch);
 bind(el.customerSearch,'keydown',e=>{if(e.key==='Enter'){e.preventDefault();return customerSearch()}});bind(el.newProductSearch,'keydown',e=>{if(e.key==='Enter'){e.preventDefault();return productSearch()}});
 bind(el.alphaOpenItem,'click',open);bind(el.alphaAddMore,'click',open);bind(el.alphaClearOrder,'click',clear);
 bind(el.addItemButton,'click',()=>{try{draft.addItem(Number(el.orderQty.value),el.newNotes.value);el.orderQty.value='1';el.newNotes.value='';el.newProductResults.replaceChildren();render();message('Item staged.')}catch(e){message(e.message)}});
 clear();message('Shared lookup ready; persistent order saving is not commissioned.');
 function dispose(){if(disposed)return;clear();disposed=true;for(const [n,t,f] of listeners)n.removeEventListener(t,f);for(const c of controls)c.disabled=true;}
 return Object.freeze({clear,dispose});
}
