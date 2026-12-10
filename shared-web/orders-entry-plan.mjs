// Server-only preparation of a normal employee order. No grant, provider,
// transaction, customer/product creation, or payment is issued here.
const exact=(o,ks)=>o!==null&&typeof o==='object'&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const dbid=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const note=x=>typeof x==='string'&&x.length<=2000&&!x.includes('\0');
const label=x=>typeof x==='string'&&x.trim().length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const code=x=>x===null||label(x);
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,100}$/.test(x);
const kinds=Object.freeze({SPECIAL_ORDER:'OOS',INDIVIDUAL_PREORDER:'PREORDER'});
const fail=()=>{throw Error('Order entry requires current verified selections.')};
const clone=x=>structuredClone(x);
export function validateOrderEntryDraft(d){
 if(!exact(d,['customerId','notes','items'])||!id(d.customerId)||!note(d.notes)||!Array.isArray(d.items)||d.items.length<1||d.items.length>50)fail();
 for(const i of d.items)if(!exact(i,['productId','variantId','quantity','notes','orderKind'])||!id(i.productId)||!(i.variantId===null||id(i.variantId))||!Number.isSafeInteger(i.quantity)||i.quantity<1||i.quantity>2147483647||!note(i.notes)||!Object.hasOwn(kinds,i.orderKind))fail();
 return clone(d);
}
// The owner evidence port returns explicit local/provider/canonical bindings,
// including variant/member mapping. No SKU/name matching or upsert on save.
export async function prepareOrderEntry({draft,requestId,actor,revision,resolveEvidence}={}){
 const d=validateOrderEntryDraft(draft);
 if(!key(requestId)||!dbid(actor)||!label(revision)||typeof resolveEvidence!=='function')fail();
 const e=await resolveEvidence({draft:clone(d),revision});
 if(!exact(e,['verified','revision','customer','items'])||e.verified!==true||e.revision!==revision||!exact(e.customer,['customerId','localId','providerId'])||e.customer.customerId!==d.customerId||!dbid(e.customer.localId)||!id(e.customer.providerId)||!Array.isArray(e.items)||e.items.length!==d.items.length)fail();
 const maps=new Map();
 const items=d.items.map((i,n)=>{
  const m=e.items[n];
  if(!exact(m,['productId','variantId','localId','providerId','active','name','sku','upc'])||m.productId!==i.productId||m.variantId!==i.variantId||!dbid(m.localId)||!id(m.providerId)||m.active!==true||!label(m.name)||!code(m.sku)||!code(m.upc))fail();
  const canonical=JSON.stringify([i.productId,i.variantId]),prior=maps.get(m.localId);
  if(prior!==undefined&&prior!==canonical)fail();
  maps.set(m.localId,canonical);
  return {...i,localProductId:m.localId,providerId:m.providerId,name:m.name,sku:m.sku,upc:m.upc,status:kinds[i.orderKind],lineKey:'hc-order-entry:'+requestId+':'+(n+1)};
 });
 return {version:'hc.orders.entry/1',requestId,actor,revision,customerId:d.customerId,localCustomerId:e.customer.localId,customerProviderId:e.customer.providerId,notes:d.notes,items};
}
// Exact product changes supported by the CURRENT Core October writer. One
// effect per stage, never combine member and family effects or silently drop
// fields. Create/edit always use the existing catalog stage/execute/readback.
export function validateOrderProductDraft(d){
 if(!d||Object.getPrototypeOf(d)!==Object.prototype)fail();
 const money=x=>typeof x==='string'&&/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(x);
 if(d.kind==='create'){
  if(!exact(d,['kind','name','sku','retail'])||!label(d.name)||!label(d.sku)||!money(d.retail))fail();
 }else if(d.kind==='edit'){
  if(!exact(d,['kind','productId','variantId','expectedVersion','field','value'])||!id(d.productId)||!(d.variantId===null||id(d.variantId))||!label(d.expectedVersion)||!['name','sku','retail'].includes(d.field)||!(d.field==='retail'?money(d.value):label(d.value))||(d.field==='name'&&d.variantId!==null))fail();
 }else fail();
 return clone(d);
}
