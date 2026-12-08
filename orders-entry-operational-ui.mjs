import {mountSpecialOrdersAlpha} from './special-orders-alpha-ui.mjs';
import {createOrdersEntryFlow} from './orders-entry-flow.mjs';
// Host uses the existing admitted Orders body and shared session. Capability
// flags describe released UI ports only, never a server-side permission grant.
export function mountOperationalOrderEntry({root,scopeRevision,learnRevisionFromRead=false,dispatch,writeDispatch,newRequestId,subscribeInvalidation,capabilities=[],readSelectedProductEvidence,notify=()=>{}}={}){
 if(!Array.isArray(capabilities)||new Set(capabilities).size!==capabilities.length||capabilities.some(x=>!['orderCreate','productCreate','productEdit'].includes(x))||typeof subscribeInvalidation!=='function'||capabilities.length&&(![writeDispatch,newRequestId].every(f=>typeof f==='function'))||capabilities.includes('productEdit')&&typeof readSelectedProductEvidence!=='function')throw TypeError('Exact released Orders entry ports required');
 const intake=mountSpecialOrdersAlpha({root,scopeRevision,learnRevisionFromRead,dispatch,notify,allowIndividualPreorderDraft:true,allowCatalogWithoutCustomer:true});
 let closed=false,unsubscribe,flow,selectedEdit=null,reading=false,handledVerified=null;
 const dispose=()=>{if(closed)return;closed=true;flow?.dispose();intake.dispose();root.replaceChildren();if(typeof unsubscribe==='function')unsubscribe()};
 try{
  unsubscribe=subscribeInvalidation(dispose);if(typeof unsubscribe!=='function')throw Error('Shared invalidation hook required');if(closed){unsubscribe();return Object.freeze({dispose})}
  if(!capabilities.length)return Object.freeze({dispose});
  const d=root.ownerDocument,make=(t,s)=>{const e=d.createElement(t);if(s!==undefined)e.textContent=s;return e};
  const panel=make('section'),h=make('h3','Review and save'),status=make('p'),summary=make('pre'),actions=make('div');
  panel.className='panel';actions.className='toolbar';status.setAttribute('role','status');summary.style.whiteSpace='pre-wrap';
  const button=(label,parent)=>{const b=make('button',label);b.type='button';parent.append(b);return b};
  const field=(label,parent)=>{const l=make('label',label+' '),i=make('input');i.type='text';l.append(i);parent.append(l);return i};
  const order=capabilities.includes('orderCreate')?button('Review order',actions):null;
  const save=button('Save reviewed change',actions),inspect=button('Check save status',actions),clear=button('Clear review',actions);
  const product=make('div'),createFields=make('div'),editFields=make('div');let create=null,edit=null,name,sku,retail,editField,editValue;
  if(capabilities.includes('productCreate')){
   createFields.append(make('h4','Create a catalog product'));
   name=field('Name',createFields);sku=field('SKU',createFields);retail=field('Retail price',createFields);retail.inputMode='decimal';
   create=button('Review new product',createFields);product.append(createFields);
  }
  if(capabilities.includes('productEdit')){
   editFields.append(make('h4','Edit selected catalog product'));
   editField=make('select');editField.setAttribute('aria-label','Product field');
   for(const v of ['name','sku','retail']){const opt=make('option',v);opt.value=v;editField.append(opt)}
   editValue=field('New value',editFields);editFields.append(editField);edit=button('Review product edit',editFields);product.append(editFields);
  }
  panel.append(h,product,actions,status,summary);root.append(panel);
  const productCreateDraft=()=>({kind:'create',name:name.value,sku:sku.value,retail:retail.value});
  const productEditDraft=()=>{const s=intake.getSelectedProduct();if(!s||!selectedEdit||s.productId!==selectedEdit.productId||s.variantId!==selectedEdit.variantId)throw Error('Select the reviewed product again.');return {kind:'edit',productId:s.productId,variantId:s.variantId,expectedVersion:selectedEdit.expectedVersion,field:editField.value,value:editValue.value}};
  const draftFor=op=>op==='orderCreate'?intake.getEntryDraft():op==='productCreate'?productCreateDraft():productEditDraft();
  function render(s){
   if(closed)return;
   const busy=reading||['STAGING','SAVING','INSPECTING'].includes(s.phase),unresolved=s.phase==='UNCONFIRMED';
   for(const b of [order,create,edit])if(b)b.disabled=busy||unresolved;
   save.disabled=busy||s.phase!=='REVIEWED';inspect.disabled=busy||!unresolved;clear.disabled=busy||unresolved;
   summary.textContent=s.summary??'';
   const messages={IDLE:'Select a customer and products, then review before saving.',STAGING:'Preparing verified review…',REVIEWED:'Review the current details, then save.',SAVING:'Saving…',INSPECTING:'Checking the original request…',UNCONFIRMED:'Save not confirmed. Do not re-enter this request. Check save status. Reference: '+(s.requestId??''),REVIEW_UNAVAILABLE:'Review unavailable. No business write was requested.',VERIFIED:'Saved and independently verified.',CLOSED:'Access ended.'};
   status.textContent=messages[s.phase]??'';
   if(s.phase==='VERIFIED'&&handledVerified!==s.requestId){
    handledVerified=s.requestId;
    const actualOrderId=s.receipt?.orderId??s.receipt?.id;
    if(s.operation==='orderCreate'){
     intake.clear();
     if(typeof actualOrderId==='string'&&/^[1-9][0-9]{0,18}$/.test(actualOrderId))status.textContent+=' Order '+actualOrderId+'.';
     status.textContent+=' Refresh the order list to see the saved record.';
    }else{
     intake.resetSelectedProduct();selectedEdit=null;
     if(s.operation==='productCreate'){name.value=sku.value=retail.value=''}
     else editValue.value='';
     status.textContent+=' Search and select the intended product again. No order line was added automatically.';
    }
   }
  }
  flow=createOrdersEntryFlow({dispatch:writeDispatch,newRequestId,subscribeInvalidation:()=>()=>{},onChange:render});
  const action=async fn=>{if(closed)return;try{await fn()}catch(e){if(!closed)status.textContent=e?.message||'Unable to complete request.'}};
  if(order)order.onclick=()=>void action(()=>flow.review('orderCreate',intake.getEntryDraft()));
  if(create)create.onclick=()=>void action(()=>flow.review('productCreate',productCreateDraft()));
  if(edit)edit.onclick=()=>void action(async()=>{
   const s=intake.getSelectedProduct();if(!s)throw Error('Select an exact product first.');
   reading=true;render(flow.state());
   try{
    const e=await readSelectedProductEvidence({productId:s.productId,variantId:s.variantId});
    if(closed)return;
    if(e?.verified!==true||e.revision!==intake.getScopeRevision()||e.productId!==s.productId||e.variantId!==s.variantId||typeof e.expectedVersion!=='string'||!e.expectedVersion)throw Error('Current product revision unavailable.');
    selectedEdit=e;
   }finally{reading=false;if(!closed)render(flow.state())}
   if(!closed)await flow.review('productEdit',productEditDraft());
  });
  save.onclick=()=>void action(()=>flow.save(draftFor(flow.state().operation)));
  inspect.onclick=()=>void action(()=>flow.inspect());
  clear.onclick=()=>{if(flow.clear())selectedEdit=null};
  render(flow.state());
  return Object.freeze({dispose,flow});
 }catch(e){dispose();throw e}
}
