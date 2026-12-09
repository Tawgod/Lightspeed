// One shared modern catalog observation and reference projection.
// Positive identity proof is independent of complete catalog coverage.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {readLightspeedCollection,requireLightspeedRows} from './readCollection.js';
const obj=x=>x&&Object.getPrototypeOf(x)===Object.prototype;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const money=x=>typeof x==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(x);
export const canonicalMoney=x=>money(x)?x.includes('.')?x.replace(/0+$/,'').replace(/\.$/,''):x:null;
const kinds=new Set(['CUSTOM','EAN','ISBN','ITF','JAN','UPC']);
const ordered=x=>x.slice().sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b),'en'));
export const equalCollection=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&hash(ordered(a))===hash(ordered(b));
export function observedCodes(p){
 if(!Array.isArray(p?.codes)||!p.codes.length||p.codes.length>500||p.codes.some(c=>!obj(c)||!kinds.has(c.type)||!literal(c.code)))return undefined;
 const a=p.codes.map(c=>({kind:c.type,value:c.code}));if(new Set(a.map(c=>JSON.stringify(c))).size!==a.length)return undefined;
 return a;
}
export function observedSuppliers(p){
 // null is an explicit empty association collection in the October profile;
 // absent/malformed is unknown. Never turn unknown into an empty list.
 if(p?.suppliers===null)return [];
 if(!Array.isArray(p?.suppliers)||p.suppliers.length>100)return undefined;
 const a=[];
 for(const s of p.suppliers){
  if(!obj(s)||Object.keys(s).some(k=>!['id','supplier_id','code','price','created_at','updated_at','deleted_at'].includes(k))||!uuid(s.supplier_id)||!(s.code===null||literal(s.code))||!(s.price===null||money(s.price))||s.deleted_at)return undefined;
  a.push({supplierId:s.supplier_id,code:s.code,price:canonicalMoney(s.price)});
 }
 if(new Set(a.map(s=>s.supplierId)).size!==a.length)return undefined;
 return a;
}
export function catalogEvidence(p,f,legacy){
 const metadata={};
 for(const [k,v,valid] of [['description',f.description,x=>x===null||typeof x==='string'&&x.length<=16384&&!x.includes('\0')],['brandId',f.brand_id,x=>x===null||uuid(x)],['categoryId',f.category_id,x=>x===null||uuid(x)],['trackInventory',f.track_inventory,x=>typeof x==='boolean']])if(valid(v))metadata[k]=v;
 const codes=observedCodes(p);if(codes)metadata.identifiers=ordered(codes);
 const links=observedSuppliers(p);if(links)metadata.suppliers=ordered(links);
 return {...legacy,metadata};
}
const endpoints={suppliers:'/api/2026-07/suppliers?page_size=1000',brands:'/api/2026-07/brands?page_size=1000',tags:'/api/2026-07/tags?page_size=1000'};
export function createLiveCatalogReferences({transport}={}){
 if(typeof transport?.request!=='function')throw Error('CATALOG_REFERENCE_TRANSPORT_REQUIRED');
 async function list(kind){
  let rows,complete=true;
  if(kind==='categories'){
   // Category cursors are IDs rather than version numbers. Follow only the
   // documented last category ID, stop at bounded limits; never infer empty.
   const seen=new Set(),all=[];let after=null;
   for(let i=0;i<5;i++){
    const raw=await transport.request('/api/2026-10/product_categories?page_size=1000&include=family'+(after?'&after='+encodeURIComponent(after):''));
    const page=requireLightspeedRows(raw);
    if(page.length>1000)throw Error('REFERENCE_BOUNDS');
    if(!page.length){rows=all;break}
    for(const x of page){if(!uuid(x?.id)||seen.has(x.id))throw Error('CATEGORY_CURSOR');seen.add(x.id);all.push(x)}
    after=page.at(-1).id;if(page.length<1000){rows=all;break}
   }
   if(!rows){rows=all;complete=false}
  }else{
   if(!Object.hasOwn(endpoints,kind))throw Error('REFERENCE_KIND');
   rows=await readLightspeedCollection({transport,path:endpoints[kind],maxPages:5,maxRows:5000});
  }
  if(rows.length>5000)throw Error('REFERENCE_BOUNDS');
  const seen=new Set(),items=[];
  for(const x of rows){
   if(!uuid(x?.id)||!literal(x.name)||seen.has(x.id))throw Error('REFERENCE_SHAPE');
   seen.add(x.id);const item={id:x.id,name:x.name};
   if(kind==='categories'){
    const parent=x.parent_id??x.parent?.id??null;if(parent!==null&&!uuid(parent))throw Error('REFERENCE_PARENT');
    if(parent!==null)item.parentId=parent;
   }
   items.push(item);
  }
  if(kind==='categories'){const byId=new Map(items.map(x=>[x.id,x]));for(const x of items){let p=x,chain=new Set();while(p?.parentId){if(chain.has(p.id))throw Error('CATEGORY_CYCLE');chain.add(p.id);p=byId.get(p.parentId);if(!p){complete=false;break}}}}
  return {items,complete};
 }
 async function verify(kind,id){if(!uuid(id))return false;const r=await list(kind);return r.items.filter(x=>x.id===id).length===1}
 return Object.freeze({list,verify});
}
