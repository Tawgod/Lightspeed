// General Preorder campaign draft and exact watch-to-request preparation.
// Existing campaign/products/requests/watch tables remain authoritative.
// No database, credential, grant, send, staged writer or automatic conversion here.
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,k)=>plain(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const literal=(x,max=100)=>typeof x==='string'&&x.length>0&&x.length<=max&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const note=x=>typeof x==='string'&&x.length<=2000&&!x.includes('\0');
const canonicalId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const localId=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>=1&&x<=2147483647;
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&iso(x+'T00:00:00.000Z');
const money=x=>typeof x==='string'&&/^(?:0|[1-9][0-9]{0,9})\.[0-9]{2}$/.test(x);
const clone=x=>JSON.parse(JSON.stringify(x));
const methods=['QUEUE','FAIR_SHARE','MANUAL'];
const fields=['name','game','orderDueAt','releaseDate','pickupWindowDays','allocationMethod','notes'];
const productFields=['productId','variantId','name','sku','msrp','orderLimit'];
const fail=s=>{throw Error(s);};
function campaignHeader(x){
 if(!exact(x,fields)||!literal(x.name,256)||!(x.game===null||literal(x.game,256))||!iso(x.orderDueAt)||!date(x.releaseDate)||!positive(x.pickupWindowDays)||!methods.includes(x.allocationMethod)||!note(x.notes))fail('Complete the campaign name, dates, pickup window and allocation method.');
 return {campaignType:'GENERAL',...clone(x)};
}
function productRow(x){
 if(!exact(x,productFields)||!canonicalId(x.productId)||!(x.variantId===null||canonicalId(x.variantId))||!literal(x.name,256)||!(x.sku===null||literal(x.sku,200))||!money(x.msrp)||!(x.orderLimit===null||positive(x.orderLimit)))fail('Choose a verified product and enter a valid price and optional order limit.');
 return clone(x);
}
const target=x=>JSON.stringify([x.productId,x.variantId]);
export function createGeneralPreorderDraft({scopeRevision,verifyProduct}={}){
 if(!literal(scopeRevision,200)||typeof verifyProduct!=='function')fail('Admitted product selection required.');
 let header=null,products=[],generation=0,selection=0,disposed=false;
 const alive=()=>{if(disposed)fail('Campaign draft is closed.');};
 const state=()=>clone({header,products});
 function clear(){generation++;selection++;header=null;products=[];}
 function setHeader(input){alive();header=campaignHeader(input);return state();}
 async function addProduct({productId,variantId,msrp,orderLimit}={}){
  alive();if(!canonicalId(productId)||!(variantId===null||canonicalId(variantId))||!money(msrp)||!(orderLimit===null||positive(orderLimit)))fail('Choose a product and enter a valid price and optional order limit.');
  const g=generation,s=++selection;
  const reply=await verifyProduct({productId,variantId});
  if(disposed)return {state:'STALE'};
  // A revoked lease invalidates even a superseded selection response.
  if(reply?.status===401||(reply?.status===200&&reply.body?.revision!==scopeRevision)){clear();disposed=true;return {state:'SESSION_REQUIRED'};}
  if(g!==generation||s!==selection)return {state:'STALE'};
  const b=reply?.body,v=b?.value,row=v?.candidates?.[0];
  if(reply?.status!==200||b?.coverage!=='COMPLETE'||!iso(b.observedAt)||v?.complete!==true||!['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(v.status)||!Array.isArray(v.candidates)||v.candidates.length!==1||row?.productId!==productId||row.variantId!==variantId||row.active!==true)fail('Product selection is no longer verified.');
  const item=productRow({productId,variantId,name:row.name,sku:row.sku??null,msrp,orderLimit});
  if(products.some(p=>target(p)===target(item)))fail('This exact product is already in the campaign. Edit its row instead.');
  products.push(item);return {state:'ADDED',draft:state()};
 }
 function editProduct(index,{msrp,orderLimit}={}){
  alive();if(!Number.isInteger(index)||!products[index])fail('Unknown campaign product.');
  products[index]=productRow({...products[index],msrp,orderLimit});return state();
 }
 function removeProduct(index){alive();if(!Number.isInteger(index)||!products[index])fail('Unknown campaign product.');products.splice(index,1);return state();}
 function review(now){
  alive();if(!header||!products.length)fail('Add campaign details and at least one product.');
  if(!iso(now)||Date.parse(header.orderDueAt)<=Date.parse(now))fail('The order cutoff must be in the future.');
  // The current stage service must re-admit all targets, fields and revisions.
  return clone({state:'DRAFT_REVIEW',scopeRevision,campaign:header,products,writeAllowed:false});
 }
 return Object.freeze({state,setHeader,addProduct,editProduct,removeProduct,review,clear,dispose(){clear();disposed=true;}});
}

// Exact local-table intent only. A host must independently admit these records,
// lock campaign/product/customer/watch/source-key rows and recompute in the
// existing transaction. Never implement this as two independent updates.
export function planGeneralPreorderRequest({campaign,product,customer,watch=null,existingRequest,sourceKey,quantity,notes,confirmed,now,complete}={}){
 const hold=reason=>({state:'REVIEW_REQUIRED',reason,writeAllowed:false});
 if(complete!==true||confirmed!==true||!iso(now)||!literal(sourceKey,512)||!positive(quantity)||!note(notes)||!localId(campaign?.id)||campaign.type!=='GENERAL'||!iso(campaign.orderDueAt)||!localId(product?.id)||product.campaignId!==campaign.id||!localId(product.localProductId)||!localId(customer?.id))return hold('INCOMPLETE_OR_UNCONFIRMED');
 if(watch!==null&&(!localId(watch?.id)||watch.sourceKey!==sourceKey||watch.customerId!==customer.id||watch.productId!==product.localProductId||!iso(watch.updatedAt)||!['WATCHING','AVAILABLE','CONVERTED'].includes(watch.status)))return hold('WATCH_IDENTITY_OR_STATE');
 if(existingRequest!==null){
  if(!localId(existingRequest?.id)||existingRequest.sourceKey!==sourceKey||existingRequest.customerId!==customer.id||existingRequest.preorderProductId!==product.id||existingRequest.quantity!==quantity||(watch!==null&&watch.status!=='CONVERTED'))return hold('SOURCE_KEY_CONFLICT');
  // Existing terminal history is not permission to create a replacement.
  return {state:'EXISTING_REQUEST',requestId:existingRequest.id,writeAllowed:false};
 }
 if(campaign.status!=='OPEN'||Date.parse(now)>=Date.parse(campaign.orderDueAt))return hold('CAMPAIGN_CLOSED');
 if(watch?.status==='CONVERTED')return hold('CONVERSION_RECONCILIATION');
 const request={preorderProductId:product.id,customerId:customer.id,requestedQuantity:quantity,notes,sourceKey,status:'REQUESTED'};
 const watchTransition=watch===null?null:{id:watch.id,sourceKey,expectedStatus:watch.status,expectedUpdatedAt:watch.updatedAt,status:'CONVERTED'};
 return {state:'DRAFT_REVIEW',campaignId:campaign.id,request,watchTransition,writeAllowed:false};
}
