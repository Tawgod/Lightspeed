// Alpha 2 operational, read-only owner-local projection. Reuse existing
// shared Core transport and modern product reader; never expose vendor rows.
// No inferred namespace completeness, price currency, cost or write grants.
import {createLightspeedTransport} from './client.js';
import {createLightspeedProductsRead} from './products.js';
import {requireLightspeedRows} from './readCollection.js';
import {timingSafeEqual} from 'node:crypto';
import {catalogEvidence,createLiveCatalogReferences} from './hcLiveCatalogEvidence.mjs';
import {createOperationalReads} from './hcOperationalReads.mjs';
import {createLightspeedCustomersRead} from './customers.js';
const path='/internal/hc/core/alpha-catalog/v1';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim()===x&&x.length>0&&!/[\x00-\x1f\x7f]/.test(x);
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const obj=x=>x&&Object.getPrototypeOf(x)===Object.prototype;
const row=x=>obj(x?.data)?x.data:obj(x)?x:null;
const codeKinds=new Set(['CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const money=x=>typeof x==='string'&&/^(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x);
const unavailable=()=>Error('ALPHA_CATALOG_UNAVAILABLE');
const need=x=>{if(!x)throw unavailable()};
const revision='hc-live-catalog-2026-10-v1';
export const hcAlphaCatalogPath=path;
export function decodeAlphaCatalogRead(x){
 if(!exact(x,['operation','input']))return null;
 const q=x.input;
 if(x.operation==='nameSearch'&&exact(q,['query'])&&literal(q.query))return x;
 if(x.operation==='poList'&&exact(q,['after'])&&(q.after===null||typeof q.after==='string'&&/^\d{1,20}$/.test(q.after)))return x;
 if(x.operation==='poDetail'&&exact(q,['poId'])&&id(q.poId))return x;
 if(x.operation==='itemBatch'&&exact(q,['ids'])&&Array.isArray(q.ids)&&q.ids.length>=1&&q.ids.length<=40&&q.ids.every(id)&&new Set(q.ids).size===q.ids.length)return x;
 if(x.operation==='inventory'&&exact(q,['productId'])&&id(q.productId))return x;
 if(x.operation==='references'&&exact(q,['kind'])&&['categories','suppliers','brands','tags'].includes(q.kind))return x;
 if(x.operation==='customerSearch'&&exact(q,['query'])&&literal(q.query)&&q.query.length>=2)return x;
 if(x.operation==='customerDetail'&&exact(q,['customerId'])&&id(q.customerId))return x;
 if(x.operation==='lookup'&&exact(q,['kind','value'])&&['SKU',...codeKinds].includes(q.kind)&&literal(q.value))return x;
 if(['selection','detail'].includes(x.operation)&&exact(q,['productId','variantId'])&&id(q.productId)&&(q.variantId===null||q.variantId===q.productId))return x;
 return null;
}
export function createAlphaCatalogRead({domain,token,currency,fetchImpl=globalThis.fetch,now=Date.now}={}){
 const transport=createLightspeedTransport({domain,token,fetchImpl,timeoutMs:3500,readRetries:0,maxResponseBytes:2*1024*1024,mutationsAllowed:false});
 const products=createLightspeedProductsRead({transport,apiVersion:'2026-10'});
 const operational=createOperationalReads({transport});
 const refs=createLiveCatalogReferences({transport}),customers=createLightspeedCustomersRead({transport,apiVersion:'2026-10'});
 const envelope=(data,complete=false)=>({version:'hc.alpha.read/1',readOnly:true,revision,complete,observedAt:new Date(now()).toISOString(),data});
 function codes(p){
  // Details may be useful even if the vendor omits codes or includes empty
  // or unsupported code entries. Never present such an array as exhaustive.
  if(!Array.isArray(p.codes)||p.codes.length>500)return null;
  const a=[],seen=new Set();let valid=true;
  for(const c of p.codes){
   if(!obj(c)||!literal(c.type)||!literal(c.code)){valid=false;continue}
   if(!codeKinds.has(c.type)){valid=false;continue}
   const pair={kind:c.type,value:c.code},k=JSON.stringify(pair);
   if(seen.has(k)){valid=false;continue}seen.add(k);a.push(pair);
  }
  return {items:a,complete:valid};
 }
 async function member(p){
  need(obj(p)&&id(p.id)&&id(p.family_id)&&literal(p.variant_name));
  const f=row(await products.family(p.id));
  need(obj(f)&&f.id===p.family_id&&['STANDARD','VARIANT','COMPOSITE'].includes(f.classification)&&Array.isArray(f.products)&&f.products.length<=200&&f.products.filter(x=>x?.id===p.id).length===1);
  if(f.classification!=='VARIANT')need(f.products.length===1);
  const variantId=f.classification==='VARIANT'?p.id:null;
  const d={productId:p.id,variantId,name:p.variant_name};
  if(typeof p.active?.in_store==='boolean')d.active=p.active.in_store;
  const identifiers=codes(p);
  return {p,f,d,identifiers};
 }
 async function read(x){
  const decoded=decodeAlphaCatalogRead(x);if(!decoded)throw unavailable();
  const {operation,input:q}=decoded;
  if(operation==='poList'||operation==='poDetail'||operation==='itemBatch'||operation==='inventory'){const r=await operational[operation==='itemBatch'?'items':operation](q);return envelope(r.data,r.complete)}
  if(operation==='nameSearch'){
   // Original product-name endpoint; resolve exact modern member before selection.
   const raw=await transport.request('/api/2026-07/products?name='+encodeURIComponent(q.query));
   const rows=Array.isArray(raw?.data)?raw.data:raw?.data&&id(raw.data.id)?[raw.data]:Array.isArray(raw)?raw:[];
   need(rows.length<=1000);const matched=rows.filter(p=>id(p.id)&&typeof p.name==='string'&&p.name.toLowerCase().includes(q.query.toLowerCase()));
   const candidates=await Promise.all([...new Set(matched.map(p=>p.id))].slice(0,8).map(async id=>{const p=row(await products.get(id));need(p?.id===id);return (await member(p)).d}));
   return envelope({status:candidates.length>1?'AMBIGUOUS':candidates.length?'CANDIDATES':'INCOMPLETE',complete:false,candidates});
  }
  if(operation==='references'){const r=await refs.list(q.kind);return envelope(r.items,r.complete);}
  if(operation==='customerSearch'||operation==='customerDetail'){
   const project=r=>{need(obj(r)&&id(r.id));const out={customerId:r.id};for(const k of ['first_name','last_name','email','phone','mobile'])if(typeof r[k]==='string'&&r[k].length<=256&&!/[\x00-\x1f\x7f]/.test(r[k]))out[k]=r[k];return out;};
   if(operation==='customerDetail'){const r=row(await customers.get(q.customerId));need(r?.id===q.customerId);return envelope(project(r),true);}
   const r=await customers.searchFirstPage(q.query);need(r.rows.length<=20);const items=r.rows.map(project);need(new Set(items.map(x=>x.customerId)).size===items.length);return envelope(items,false);
  }
  if(operation==='lookup'){
   const a=await products.lookupSkuCandidates(q.value,{allowPartialCandidates:true});
   need(a.rows.length<=8);
   const kind=q.kind==='SKU'?'CUSTOM':q.kind;
   const matches=a.rows.filter(p=>codes(p)?.items.some(c=>c.kind===kind&&c.value===q.value));
   const candidates=await Promise.all(matches.map(async p=>(await member(p)).d));
   // The SKU filter is not proof of complete catalog coverage. Incomplete
   // absence is not NO_MATCH; positive candidates require explicit selection.
   return envelope({status:candidates.length>1?'AMBIGUOUS':candidates.length?'CANDIDATES':'INCOMPLETE',complete:false,candidates});
  }
  const p=row(await products.get(q.productId));need(p?.id===q.productId);
  const {f,d,identifiers}=await member(p);need(d.variantId===q.variantId);
  if(operation==='selection')return envelope({status:'VERIFIED_SELECTION',complete:true,candidates:[d]},true);
  const data={productId:d.productId,variantId:d.variantId,name:d.name};
  // Only expose the full identifier collection when every entry is verified.
  // Partial product detail still carries the verified native identity/name.
  if(identifiers?.complete){data.identifiers=identifiers.items;const custom=identifiers.items.filter(x=>x.kind==='CUSTOM');if(custom.length===1)data.sku=custom[0].value;}
  if(typeof f.description==='string'&&f.description.length<=16384&&!f.description.includes('\0'))data.description=f.description;
  if(/^[A-Z]{3}$/.test(currency??'')&&money(p.prices?.price_excluding_tax))data.retail={amount:p.prices.price_excluding_tax,currency,basis:'price_excluding_tax'};
  const metadata=catalogEvidence(p,f,{}).metadata;
  for(const k of ['brandId','categoryId'])if(Object.hasOwn(metadata,k))data[k]=metadata[k];
  if(Object.hasOwn(metadata,'suppliers')&&currency==='USD')data.supplierLinks=metadata.suppliers.map(s=>({supplierId:s.supplierId,...(s.code!==null?{supplierCode:s.code}:{}),cost:s.price===null?null:{amount:s.price,currency,basis:'supplier_price'}}));
  // Never infer generic wholesale or absent fields; partial details remain partial.
  return envelope(data,false);
 }
 async function probe(){
  let stage='LIST';
  const failure=e=>{const http=e?.code==='LIGHTSPEED_HTTP'&&Number.isInteger(e.status)&&e.status>=400&&e.status<=599?'HTTP_'+e.status:['LIGHTSPEED_NETWORK','LIGHTSPEED_RESPONSE','LIGHTSPEED_RESPONSE_JSON','LIGHTSPEED_INCOMPLETE_READ'].includes(e?.code)?e.code:'INVALID_SHAPE';return stage+'_'+http};
  try{
   const body=await transport.request('/api/2026-10/products?page_size=1');
   const rows=requireLightspeedRows(body);
   if(!rows.length)return 'EMPTY';
   if(rows.length!==1||!id(rows[0].id))return 'LIST_BOUNDS_OR_ID';
   stage='DETAIL';const p=row(await products.get(rows[0].id));if(p?.id!==rows[0].id)return 'DETAIL_ID';
   if(!id(p.family_id))return 'DETAIL_FAMILY_ID';
   if(!literal(p.variant_name))return 'DETAIL_NAME';
   stage='FAMILY';const f=row(await products.family(p.id));
   if(!obj(f)||f.id!==p.family_id)return 'FAMILY_ID';
   if(!['STANDARD','VARIANT','COMPOSITE'].includes(f.classification))return 'FAMILY_CLASSIFICATION';
   if(!Array.isArray(f.products))return 'FAMILY_MEMBERS_ABSENT';
   if(f.products.length>200||f.products.filter(x=>x?.id===p.id).length!==1||f.classification!=='VARIANT'&&f.products.length!==1)return 'FAMILY_MEMBERS';
   stage='CODES';const c=codes(p);
   if(!c?.complete)return 'PASS_DETAIL_CODES_PARTIAL';
   return 'PASS';
  }catch(e){return failure(e)}
 }
 async function probeLookup(){
  try{
   const rows=requireLightspeedRows(await transport.request('/api/2026-10/products?page_size=10'));
   if(rows.length>10)return 'BOUNDS';
   for(const p of rows){
    if(!id(p?.id))continue;
    const candidates=codes(p)?.items??[];
    const code=candidates.find(x=>x.kind==='CUSTOM')??candidates[0];if(!code)continue;
    const result=await read({operation:'lookup',input:{kind:code.kind,value:code.value}});
    return result.data.candidates.some(c=>c.productId===p.id)?'PASS':'SAMPLE_NOT_RETURNED';
   }
   return 'NO_VALID_SAMPLE';
  }catch(e){return e?.code==='LIGHTSPEED_HTTP'&&Number.isInteger(e.status)&&e.status>=400&&e.status<=599?'HTTP_'+e.status:e?.code==='LIGHTSPEED_INCOMPLETE_READ'?'INCOMPLETE':'UNAVAILABLE'}
 }
 async function probeOperational(){
  const result={};
  const verify=async(key,fn)=>{try{const v=await fn();result[key]=v?'PASS':'EMPTY_OR_PARTIAL';return v}catch(e){result[key]=e?.code==='LIGHTSPEED_HTTP'?'HTTP_'+e.status:typeof e?.code==='string'&&/^LIGHTSPEED_[A-Z_]+$/.test(e.code)?e.code:'UNAVAILABLE';return null}};
  let purchase;
  await verify('poList',async()=>{const r=await operational.poList({after:null});purchase=r.data.items[0];return !!purchase});
  if(purchase){let detail;await verify('poDetail',async()=>{detail=await operational.poDetail({poId:purchase.poId});return detail.data.poId===purchase.poId&&detail.data.lines.length>0});if(detail?.data.lines.length)await verify('poItemBatch',async()=> (await operational.items({ids:[detail.data.lines[0].productId]})).complete);}
  let p;
  await verify('productSample',async()=>{const rows=requireLightspeedRows(await transport.request('/api/2026-10/products?page_size=1'));need(rows.length===1&&id(rows[0].id));p=rows[0];return true});
  if(p){
   await verify('itemBatch',async()=> (await operational.items({ids:[p.id]})).complete);
   await verify('inventory',async()=> (await operational.inventory({productId:p.id})).data.length>0);
   await verify('nameSearch',async()=>{const legacy=row(await transport.request('/api/2.0/products/'+encodeURIComponent(p.id)));need(legacy.id===p.id&&literal(legacy.name));const r=await read({operation:'nameSearch',input:{query:legacy.name}});return r.data.candidates.some(x=>x.productId===p.id)});
  }
  await verify('customerList',async()=>{const rows=requireLightspeedRows(await transport.request('/api/2026-10/customers?page_size=5'));const c=rows.find(x=>literal(x.first_name)&&x.first_name.length>=2&&id(x.id));if(!c)return false;const detail=await read({operation:'customerDetail',input:{customerId:c.id}});need(detail.data.customerId===c.id);const search=await read({operation:'customerSearch',input:{query:[c.first_name,c.last_name].filter(Boolean).join(' ')}});result.customerSearch=search.data.some(x=>x.customerId===c.id)?'PASS':'PARTIAL';return true});
  return result;
 }
 return Object.freeze({read,probe,probeLookup,probeOperational});
}
const keyOk=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function matches(a,b){return keyOk(a)&&keyOk(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'))}
export function createAlphaCatalogMount({environment:e,fetchImpl=globalThis.fetch,log=console.info}={}){
 const target=e?.RAILWAY_PROJECT_ID==='f7e91de7-43f6-472e-b4ca-46b0623f8e0e'&&e.RAILWAY_ENVIRONMENT_ID==='c562fbb2-8431-4beb-834d-6938b3a2ad10'&&e.RAILWAY_SERVICE_ID==='ed2adc5f-686b-4cc7-98d8-15e50b4efe95';
 let reader=null,inflight=0;
 if(target&&e.HC_CORE_ALPHA_READ_ENABLED==='true'&&keyOk(e.HC_CORE_ALPHA_READ_TOKEN))try{
  reader=createAlphaCatalogRead({domain:e.LIGHTSPEED_DOMAIN,token:e.LIGHTSPEED_TOKEN,currency:e.HC_CORE_ALPHA_CURRENCY,fetchImpl});
 }catch{log('HC_ALPHA_CORE_CONFIG:UNAVAILABLE')}
 const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body))};
 async function handle(req,res,next){
  if(req.url!==path)return next();
  if(req.method!=='POST')return send(res,405,{status:'METHOD_NOT_ALLOWED'});
  const auth=req.headers.authorization;
  if(typeof auth!=='string'||!auth.startsWith('Bearer ')||!matches(auth.slice(7),e?.HC_CORE_ALPHA_READ_TOKEN)||req.headers.cookie||req.headers.origin)return send(res,403,{status:'DENIED'});
  if(!reader||inflight>=6)return send(res,503,{status:'UNAVAILABLE'});
  if(req.headers['content-type']!=='application/json'||req.headers['transfer-encoding']||req.headers['content-encoding']||!/^[1-9][0-9]{0,3}$/.test(req.headers['content-length']??'')||Number(req.headers['content-length'])>2048)return send(res,400,{status:'INVALID_INPUT'});
  inflight++;try{
   let n=0;const chunks=[];for await(const b of req){n+=b.length;if(n>2048)throw unavailable();chunks.push(b)}
   if(n!==Number(req.headers['content-length']))return send(res,400,{status:'INVALID_INPUT'});
   let x;try{x=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return send(res,400,{status:'INVALID_INPUT'})}
   if(exact(x,['operation','input'])&&x.operation==='connection'&&exact(x.input,[]))return send(res,200,{status:'READY',profile:'hc-alpha-catalog-read/1'});
   if(!decodeAlphaCatalogRead(x))return send(res,400,{status:'INVALID_INPUT'});
   const result=await reader.read(x);
   if(Buffer.byteLength(JSON.stringify(result))>262144)throw unavailable();
   return send(res,200,result);
  }catch{return send(res,503,{status:'UNAVAILABLE'})}finally{inflight--}
 }
 async function probe(){
  if(!reader||e.HC_CORE_ALPHA_PROBE!=='true')return;
  try{log('HC_ALPHA_CORE_SOURCE:'+await reader.probe());log('HC_ALPHA_CORE_LOOKUP:'+await reader.probeLookup());const outcomes=await reader.probeOperational();for(const [k,v] of Object.entries(outcomes))log('HC_OPERATIONAL_READ_'+k+':'+v)}catch(e){const s=e?.code==='LIGHTSPEED_HTTP'&&[401,403,404,429].includes(e.status)?'HTTP_'+e.status:'UNAVAILABLE';log('HC_ALPHA_CORE_SOURCE:'+s)}
 }
 return Object.freeze({handle,probe,ready:!!reader});
}
