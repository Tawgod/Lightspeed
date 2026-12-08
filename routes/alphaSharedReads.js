import {receiptOperations} from '../services/lightspeed/alphaReadReceipt.js';
// Alpha read handler: no listener, credentials, session implementation, or legacy fallback.
// Central Security and domain admission adapters are mandatory server dependencies.
import {createLightspeedTransport} from '../services/lightspeed/client.js';
import {readLightspeedCollection} from '../services/lightspeed/readCollection.js';
import {createV10JanuaryReadProvider} from '../services/lightspeed/januaryReadProvider.js';
import {createLightspeedCatalogRead} from '../services/lightspeed/catalog.js';
import {createLightspeedCustomersRead} from '../services/lightspeed/customers.js';
import {createLightspeedStoreCreditRead} from '../services/lightspeed/storeCredit.js';
import {createLightspeedPurchaseOrdersRead} from '../services/lightspeed/purchaseOrders.js';
import {createLightspeedSalesRead} from '../services/lightspeed/sales.js';
import {createLightspeedFulfillmentsRead} from '../services/lightspeed/fulfillments.js';
const BASE='/api/hc/v1';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const kinds=new Set(['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN']);
const routes=Object.freeze([
 ['catalog.lookup','/catalog/lookup','lookup'],
 ['catalog.name','/catalog/search','name'],
 ['catalog.selection','/catalog/selection','selection'],
 ['product.read','/products/:id','product'],
 ['inventory.read','/inventory/products/:id','inventory'],
 ['catalog.categories','/categories','categories'],
 ['catalog.brands','/brands','brands'],
 ['catalog.tags','/tags','tags'],
 ['catalog.suppliers','/suppliers','suppliers'],
 ['customer.search','/customers/search','customerSearch'],
 ['customer.read','/customers/:id','customer'],
 ['customer.credit','/customers/:id/credit','credit'],
 ['purchaseOrder.list','/purchase-orders','purchaseOrders'],
 ['purchaseOrder.read','/purchase-orders/:id','purchaseOrder'],
 ['sale.search','/sales/search','saleSearch'],
 ['sale.read','/sales/:id','sale'],
 ['fulfillment.read','/sales/:id/fulfillments','fulfillments'],
 ['configuration.account','/configuration/account','account'],
 ['configuration.outlets','/configuration/outlets','outlets'],
 ['configuration.registers','/configuration/registers','registers'],
 ['catalog.customFields','/catalog/custom-fields','customFieldDefinitions'],
 ['catalog.productCustomFields','/products/:id/custom-fields','customFieldValues'],
 ['purchaseOrder.receipts','/purchase-orders/:id/receipts','receipts']
].map(r=>Object.freeze(r)));
export const ALPHA_READ_ROUTES=routes;
const exactKeys=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
const scopeKeys=['tenant','environment','location','sourceRef','revision'];
function match(url){
 for(const [operation,path,method] of routes){
   const parts=(BASE+path).split('/'),actual=url.pathname.split('/');
   if(parts.length!==actual.length)continue;
   let targetId=null,ok=true;
   for(let i=0;i<parts.length;i++){if(parts[i]===':id'){if(!id(actual[i])){ok=false;break}targetId=actual[i]}else if(parts[i]!==actual[i]){ok=false;break}}
   if(ok)return {operation,method,targetId};
 }
 return null;
}
function inputFor(route,params){
 const p={};for(const [k,v] of params){if(Object.hasOwn(p,k)||!['value','kind','supplierId','manufacturerId','q','limit','productId','variantId','invoiceNumber','customerId','state','matchFields'].includes(k))throw Error('INVALID');p[k]=v;}
 const m=route.method;
 if(m==='lookup'){
   if(!exactKeys(p,['value','kind','supplierId','manufacturerId'])||!literal(p.value)||(p.kind!==undefined&&!kinds.has(p.kind))||(p.supplierId!==undefined&&(p.kind!=='SUPPLIER_SKU'||!id(p.supplierId)))||(p.manufacturerId!==undefined&&(p.kind!=='MANUFACTURER_PART'||!id(p.manufacturerId))))throw Error('INVALID');
   return p;
 }
 if(m==='name'||m==='customerSearch'){
   if(!exactKeys(p,m==='name'?['q','limit','matchFields']:['q','limit'])||!literal(p.q)||(p.limit!==undefined&&!/^(?:[1-9]|[1-9][0-9]|100)$/.test(p.limit)))throw Error('INVALID');
   const result={q:p.q,limit:Number(p.limit??20)};
   if(p.matchFields!==undefined){const fields=p.matchFields.split(',');const allowed=['name','description','supplierDescription','brand','manufacturer','identifier'];if(!fields.includes('name')||fields.length>allowed.length||new Set(fields).size!==fields.length||fields.some(f=>!allowed.includes(f)))throw Error('INVALID');result.matchFields=Object.freeze(fields);}
   return result;
 }
 if(m==='saleSearch'){
   if(!exactKeys(p,['invoiceNumber','customerId','state','limit'])||!(p.invoiceNumber||p.customerId||p.state)||(p.invoiceNumber!==undefined&&!literal(p.invoiceNumber))||(p.customerId!==undefined&&!id(p.customerId))||(p.state!==undefined&&!/^[A-Za-z0-9_-]{1,40}$/.test(p.state))||(p.limit!==undefined&&!/^(?:[1-9]|[1-9][0-9]|100)$/.test(p.limit)))throw Error('INVALID');
   return {...p,limit:Number(p.limit??20)};
 }
 if(m==='selection'){
   if(!exactKeys(p,['productId','variantId'])||!id(p.productId)||!(p.variantId===''||id(p.variantId)))throw Error('INVALID');
   return {productId:p.productId,variantId:p.variantId===''?null:p.variantId};
 }
 if(['product','inventory','customFieldValues'].includes(m)){
   if(!exactKeys(p,['variantId'])||!(p.variantId===''||id(p.variantId)))throw Error('INVALID');
   return {id:route.targetId,variantId:p.variantId===''?null:p.variantId};
 }
 if(Object.keys(p).length)throw Error('INVALID');
 return route.targetId===null?{}:{id:route.targetId};
}
// Only admitted domain projections may cross this boundary. Fixed allowlists
// below prevent arbitrary raw vendor values, nested properties, or PII spill.
const sourceFields={sourceRevision:'text',observedAt:'text'};
const schemas={
 lookup:{status:'status',complete:'boolean',candidates:[{productId:'id',variantId:'nullableId',name:'text',active:'boolean'}]},
 name:{status:'status',complete:'boolean',candidates:[{productId:'id',variantId:'nullableId',name:'text',active:'boolean'}]},
 selection:{status:'status',complete:'boolean',candidates:[{productId:'id',variantId:'nullableId',name:'text',active:'boolean'}]},
 product:{productId:'id',variantId:'nullableId',name:'text',sku:'text',description:'text',retail:'money',wholesale:'money',categoryId:'nullableId',brandId:'nullableId',tagIds:['id'],supplierLinks:[{supplierId:'id',supplierCode:'text',cost:'money'}],identifiers:[{kind:'kind',value:'text'}]},
 inventory:{productId:'id',variantId:'nullableId',outletId:'id',quantity:'decimal',unit:'text',asOf:'text',wholesaleValue:'money',retailValue:'money'},
 categories:[{id:'id',name:'text',parentId:'nullableId'}],brands:[{id:'id',name:'text'}],tags:[{id:'id',name:'text'}],suppliers:[{id:'id',name:'text'}],
 customerSearch:[{customerId:'id',name:'text'}],customer:{customerId:'id',name:'text'},
 credit:{customerId:'id',balance:'money',balanceStatus:'balanceStatus',...sourceFields},
 purchaseOrders:[{poId:'id',status:'text',supplierId:'id',outletId:'id',...sourceFields}],
 purchaseOrder:{poId:'id',status:'text',supplierId:'id',outletId:'id',...sourceFields,lines:[{lineId:'id',productId:'id',variantId:'nullableId',ordered:'decimal',received:'decimal',unit:'text',receivedState:'receivedState',supplierSku:'text'}]},
 saleSearch:[{saleId:'id',customerId:'nullableId',status:'text',state:'text',invoiceNumber:'text'}],
 sale:{saleId:'id',customerId:'nullableId',status:'text',...sourceFields,lines:[{lineId:'id',productId:'id',variantId:'nullableId',quantity:'decimal',unit:'text'}]},
 fulfillments:[{fulfillmentId:'id',saleId:'id',status:'text',pickedUpQuantity:'decimal',unit:'text',...sourceFields}],
 account:{accountId:'id',name:'text',currency:'text',timezone:'text'},outlets:[{outletId:'id',name:'text'}],registers:[{registerId:'id',outletId:'id',name:'text'}],
 customFieldDefinitions:[{definitionId:'id',name:'text',title:'text',type:'text'}],customFieldValues:[{definitionId:'id',value:'scalar'}],
 receipts:{poId:'id',...sourceFields,deliveries:[{deliveryId:'id',outletId:'id',lines:[{deliveryLineId:'id',poLineId:'id',productId:'id',variantId:'nullableId',received:'decimal',unit:'text',receivedState:'receivedState'}]}]}
};
const decimal=x=>typeof x==='string'&&/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x);
const statuses=new Set(['EXACT_UNIQUE','AMBIGUOUS','NO_MATCH','INCOMPLETE','UNAVAILABLE','CANDIDATES','VERIFIED_SELECTION']);
function project(value,schema){
 if(schema==='balanceStatus'&&['VERIFIED','UNKNOWN','UNAVAILABLE'].includes(value)||schema==='receivedState'&&['VERIFIED_ZERO','VERIFIED_POSITIVE','UNKNOWN'].includes(value))return value;
 if(schema==='scalar'){if(value===null||typeof value==='boolean'||typeof value==='string'&&value.length<=16384&&!/[\u0000]/.test(value))return value;throw Error('PROJECTION')}
 if(schema==='nullableId'){if(value===null||id(value))return value;throw Error('PROJECTION')}
 if(value===null&&['decimal','money','text'].includes(schema))return null;
 if(schema==='id'&&id(value)||schema==='text'&&typeof value==='string'&&value.length<=16384&&!/[\u0000]/.test(value)||schema==='boolean'&&typeof value==='boolean'||schema==='decimal'&&decimal(value)||schema==='status'&&statuses.has(value)||schema==='kind'&&kinds.has(value))return value;
 if(schema==='money'){if(!value||!decimal(value.amount)||typeof value.currency!=='string'||!(/^[A-Z]{3}$/).test(value.currency)||!literal(value.basis))throw Error('PROJECTION');return {amount:value.amount,currency:value.currency,basis:value.basis}}
 if(Array.isArray(schema)){if(!Array.isArray(value)||value.length>500)throw Error('PROJECTION');return value.map(v=>project(v,schema[0]))}
 if(schema&&typeof schema==='object'&&value&&typeof value==='object'&&!Array.isArray(value)){
   const out={};for(const [k,s] of Object.entries(schema))if(Object.hasOwn(value,k))out[k]=project(value[k],s);return out;
 }
 throw Error('PROJECTION');
}
// This factory only composes existing GET readers. A request-scoped transport
// supplied by the handler rechecks central authority before each vendor request.
export function createAlphaReadSources({domain,token,fetchImpl,clock,productApiVersion='2.0',domainApiVersion}={}){
 if(domainApiVersion!==undefined&&domainApiVersion!=='2026-10')throw TypeError('Reviewed domain API version required');
 const canonical=createLightspeedTransport({domain,token,...(fetchImpl?{fetchImpl}:{}),mutationsAllowed:false,readRetries:0});
 return ({scope,beforeRequest})=>{
   let count=0;
   const transport=Object.freeze({async request(path,options={}){
     if((options.method??'GET')!=='GET'||options.body!==undefined||++count>60)throw Error('READ_LIMIT');
     await beforeRequest(path);
     return canonical.request(path,options);
   }});
   const provider=createV10JanuaryReadProvider({transport,scope,clock,productApiVersion});
   const refs=createLightspeedCatalogRead({transport}),customers=createLightspeedCustomersRead({transport,apiVersion:domainApiVersion}),credit=createLightspeedStoreCreditRead({transport}),po=createLightspeedPurchaseOrdersRead({transport}),sales=createLightspeedSalesRead({transport,apiVersion:domainApiVersion}),fulfillment=createLightspeedFulfillmentsRead({transport});
   const list=path=>readLightspeedCollection({transport,path,maxPages:20,maxRows:20000});
   const saleSearch=x=>{let path='/api/'+(domainApiVersion??'2026-04')+'/search?type=sales&page_size=100';for(const [local,remote] of [['invoiceNumber','invoice_number'],['customerId','customer_id'],['state','state']])if(x[local]!==undefined)path+='&'+remote+'='+encodeURIComponent(x[local]);return readLightspeedCollection({transport,path,pagination:'offset',maxPages:20,maxRows:20000})};
   // Direct PO detail is now documented; do not require collection access
   // or synthesize missing IDs via the legacy normalizer.
   const purchaseOrder=async x=>{const base='/api/'+(domainApiVersion??'2026-04')+'/purchase_orders/'+encodeURIComponent(x.id);const raw=await transport.request(base);const header=raw&&typeof raw==='object'&&Object.hasOwn(raw,'data')?raw.data:raw;if(header?.id!==x.id)throw Error('INCOMPLETE');return {header,lines:await list(base+'/line_items?page_size=1000')}};
   const receipts=async x=>{const base='/api/'+(domainApiVersion??'2026-07')+'/purchase_orders/'+encodeURIComponent(x.id)+'/deliveries';const rows=await list(base+'?page_size=1000');if(rows.some(r=>!id(r?.id))||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('INCOMPLETE');const deliveries=[];for(const row of rows)deliveries.push({raw:row,lines:await list(base+'/'+encodeURIComponent(row.id)+'/line_items?page_size=1000')});return {poId:x.id,deliveries}};
   return Object.freeze({product:x=>provider.product(x.id),inventory:x=>provider.quantities(x.id),categories:()=>refs.categories(),brands:()=>refs.brands(),tags:()=>refs.tags(),suppliers:()=>refs.suppliers(),customerSearch:x=>customers.search(x.q),customer:x=>customers.get(x.id),credit:x=>credit.get(x.id),purchaseOrders:()=>domainApiVersion?list('/api/2026-10/purchase_orders?page_size=1000'):po.list(),purchaseOrder,sale:x=>sales.get(x.id),fulfillments:x=>fulfillment.forSale(x.id),saleSearch,account:()=>transport.request('/api/2026-04/retailer'),outlets:()=>list('/api/2026-04/outlets?page_size=1000'),registers:()=>list('/api/2026-07/registers?page_size=1000'),customFieldDefinitions:()=>transport.request('/api/2026-07/workflows/custom_fields?entity=product'),customFieldValues:x=>transport.request('/api/2026-07/workflows/custom_fields/values?entity=product&entity_id='+encodeURIComponent(x.id)),receipts});
 };
}
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const nonnegative=x=>decimal(x)&&!x.startsWith('-');
const positive=x=>nonnegative(x)&&/[1-9]/.test(x);
const requireFields=(o,fields)=>{if(!fields.every(k=>Object.hasOwn(o,k)))throw Error('PROJECTION')};
function sourceEvidence(o){if(!literal(o.sourceRevision)||!utc(o.observedAt))throw Error('PROJECTION')}
function receiptQuantity(l){
 requireFields(l,['received','receivedState','unit']);
 if(!literal(l.unit))throw Error('PROJECTION');
 if(l.receivedState==='UNKNOWN'?l.received!==null:l.receivedState==='VERIFIED_ZERO'?(!nonnegative(l.received)||positive(l.received)):l.receivedState==='VERIFIED_POSITIVE'?!positive(l.received):true)throw Error('PROJECTION');
}
function verifyProjection(method,input,data,complete,scope,observedAt){
 const identities={categories:'id',brands:'id',tags:'id',suppliers:'id',outlets:'outletId',registers:'registerId',customFieldDefinitions:'definitionId',customFieldValues:'definitionId'};
 const key=identities[method];
 if(key&&(data.some(x=>!id(x[key]))||new Set(data.map(x=>x[key])).size!==data.length))throw Error('PROJECTION');
 if(method==='registers'&&data.some(x=>!id(x.outletId)))throw Error('PROJECTION');
 if(method==='customFieldValues'&&data.some(x=>!Object.hasOwn(x,'value')))throw Error('PROJECTION');
 if(['lookup','name','selection'].includes(method)){
   if(typeof data.status!=='string'||typeof data.complete!=='boolean'||data.complete!==complete||!Array.isArray(data.candidates))throw Error('PROJECTION');
   for(const c of data.candidates)if(!id(c.productId)||!Object.hasOwn(c,'variantId')||typeof c.name!=='string')throw Error('PROJECTION');
   const keys=data.candidates.map(c=>JSON.stringify([c.productId,c.variantId]));
   if(new Set(keys).size!==keys.length)throw Error('PROJECTION');
   if(data.status==='EXACT_UNIQUE'&&(!complete||keys.length!==1||method==='name'))throw Error('PROJECTION');
   if(data.status==='VERIFIED_SELECTION'&&(!complete||keys.length!==1||method!=='selection'))throw Error('PROJECTION');
   if(data.status==='NO_MATCH'&&(!complete||keys.length!==0))throw Error('PROJECTION');
   if(data.status==='AMBIGUOUS'&&keys.length<2)throw Error('PROJECTION');
   if(['INCOMPLETE','UNAVAILABLE'].includes(data.status)&&complete)throw Error('PROJECTION');
   if(method==='selection'&&['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(data.status)&&(data.candidates[0].productId!==input.productId||data.candidates[0].variantId!==input.variantId))throw Error('PROJECTION');
 }
 const identity={product:'productId',inventory:'productId',customer:'customerId',credit:'customerId',purchaseOrder:'poId',sale:'saleId',account:'accountId',receipts:'poId'}[method];
 // Provider identifiers may differ from canonical domain IDs; domain admission
 // owns the mapping. Require a visible canonical identity, not an empty success.
 if(identity&&!id(data[identity]))throw Error('PROJECTION');
 if(['product','inventory'].includes(method)&&!Object.hasOwn(data,'variantId'))throw Error('PROJECTION');
 if(['product','inventory'].includes(method)&&(data.productId!==input.id||data.variantId!==input.variantId))throw Error('PROJECTION');
 if(['customer','credit','purchaseOrder','receipts','sale'].includes(method)&&data[identity]!==input.id)throw Error('PROJECTION');
 if(method==='inventory'){
   requireFields(data,['outletId','quantity','unit','asOf']);
   if(!id(data.outletId)||data.outletId!==scope.location)throw Error('PROJECTION');
   if(data.unit!==null&&!literal(data.unit))throw Error('PROJECTION');
   if(data.asOf!==null&&(!utc(data.asOf)||Date.parse(data.asOf)>Date.parse(observedAt)))throw Error('PROJECTION');
   // A known quantity requires explicit unit and source-effective time.
   // An unavailable quantity remains null, never inferred from absent outlets.
   if(data.quantity!==null&&(!decimal(data.quantity)||!literal(data.unit)||!utc(data.asOf)))throw Error('PROJECTION');
   if(complete&&data.quantity===null)throw Error('PROJECTION');
 }
 if(method==='credit'){
   requireFields(data,['balance','balanceStatus']);
   sourceEvidence(data);
   if(data.balanceStatus==='VERIFIED'?data.balance===null:data.balance!==null)throw Error('PROJECTION');
   if(complete&&data.balanceStatus!=='VERIFIED')throw Error('PROJECTION');
 }
 if(method==='customerSearch'||method==='saleSearch'){
   const key=method==='customerSearch'?'customerId':'saleId';
   if(data.some(x=>!id(x[key]))||new Set(data.map(x=>x[key])).size!==data.length)throw Error('PROJECTION');
   if(method==='saleSearch'&&data.some(x=>(input.customerId!==undefined&&x.customerId!==input.customerId)||(input.invoiceNumber!==undefined&&x.invoiceNumber!==input.invoiceNumber)||(input.state!==undefined&&x.state!==input.state)))throw Error('PROJECTION');
 }
 if(method==='fulfillments'){
   if(data.some(x=>!id(x.fulfillmentId)||x.saleId!==input.id||!literal(x.status))||new Set(data.map(x=>x.fulfillmentId)).size!==data.length)throw Error('PROJECTION');
   for(const x of data){sourceEvidence(x);requireFields(x,['pickedUpQuantity']);if(x.pickedUpQuantity!==null&&(!nonnegative(x.pickedUpQuantity)||!literal(x.unit)))throw Error('PROJECTION')}
 }
 if(method==='purchaseOrders'||method==='purchaseOrder'){
   const headers=method==='purchaseOrders'?data:[data];
   if(new Set(headers.map(x=>x.poId)).size!==headers.length)throw Error('PROJECTION');
   for(const x of headers){if(!id(x.poId)||!id(x.supplierId)||!id(x.outletId)||!literal(x.status))throw Error('PROJECTION');sourceEvidence(x)}
 }
 if(method==='purchaseOrder'){
   if(!Array.isArray(data.lines))throw Error('PROJECTION');
   for(const l of data.lines){requireFields(l,['ordered']);if(l.ordered!==null&&!nonnegative(l.ordered))throw Error('PROJECTION');receiptQuantity(l)}
 }
 if(method==='receipts'){sourceEvidence(data);if(!Array.isArray(data.deliveries))throw Error('PROJECTION');for(const d of data.deliveries){if(!Array.isArray(d.lines))throw Error('PROJECTION');for(const l of d.lines)receiptQuantity(l)}}
 if(method==='sale'){
   sourceEvidence(data);requireFields(data,['customerId','status','lines']);
   if(!literal(data.status)||!Array.isArray(data.lines))throw Error('PROJECTION');
   for(const l of data.lines){requireFields(l,['productId','variantId','quantity','unit']);if(!id(l.productId)||!literal(l.unit)||(l.quantity!==null&&!decimal(l.quantity))||(complete&&l.quantity===null))throw Error('PROJECTION')}
 }
 if(method==='purchaseOrder'&&(!Array.isArray(data.lines)||data.lines.some(l=>!id(l.lineId)||!id(l.productId)||!Object.hasOwn(l,'variantId'))||new Set(data.lines.map(l=>l.lineId)).size!==data.lines.length))throw Error('PROJECTION');
 if(method==='receipts'&&(!Array.isArray(data.deliveries)||data.deliveries.some(d=>!id(d.deliveryId)||!id(d.outletId)||!Array.isArray(d.lines)||d.lines.some(l=>!id(l.deliveryLineId)||!id(l.poLineId)||!id(l.productId)||!Object.hasOwn(l,'variantId'))||new Set(d.lines.map(l=>l.deliveryLineId)).size!==d.lines.length)||new Set(data.deliveries.map(d=>d.deliveryId)).size!==data.deliveries.length))throw Error('PROJECTION');
 if(['customerSearch','saleSearch'].includes(method)&&data.length>input.limit)throw Error('PROJECTION');
 if(method==='sale'&&(!Array.isArray(data.lines)||data.lines.some(l=>!id(l.lineId))||new Set(data.lines.map(l=>l.lineId)).size!==data.lines.length))throw Error('PROJECTION');
}
const noStore={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const send=(res,status,body)=>{res.writeHead(status,noStore);res.end(JSON.stringify(body))};
const err=(res,status,code)=>send(res,status,{version:'hc.alpha.read/1',readOnly:true,error:{code}});
// authorize(req,{operation,input,phase,previous}) is a SECURITY-owned adapter,
// returning a current server-bound scope + authority binding or null. Not a
// credential parser. admit is DOMAIN-owned; it must independently verify source
// identity/coverage/currentness, field rights and canonical projection.
export function createAlphaSharedReadHandler({authorize,admit,createSources,getLookup,mapTarget,assertAvailable=()=>{},authorityFailure,confirmDisclosure,confirmAuthority,completeActivity,captureRetrieval,environment='test'}={}){
 if(environment!=='test'||typeof authorize!=='function'||typeof admit!=='function'||typeof createSources!=='function'||typeof getLookup!=='function'||typeof mapTarget!=='function'||typeof assertAvailable!=='function'||(authorityFailure!==undefined&&typeof authorityFailure!=='function')||(confirmDisclosure!==undefined&&typeof confirmDisclosure!=='function')||(confirmAuthority!==undefined&&typeof confirmAuthority!=='function')||(completeActivity!==undefined&&typeof completeActivity!=='function')||(captureRetrieval!==undefined&&typeof captureRetrieval!=='function'))throw TypeError('Central authority and domain adapters required');
 return async(req,res)=>{
   let route,input;
   try{if(req.method!=='GET')return err(res,405,'METHOD_NOT_ALLOWED');
     if(typeof req.url!=='string'||req.url.length>2048||!req.url.startsWith(BASE+'/')||req.url.includes('#')||req.url.includes('\\')||/[\u0000-\u001f\u007f]/.test(req.url)||req.url.split('?')[0].split('/').some(x=>x==='.'||x==='..')||/%2f|%5c|%2e/i.test(req.url.split('?')[0]))return err(res,404,'NOT_FOUND');
     const url=new URL(req.url,'http://localhost');route=match(url);if(!route)return err(res,404,'NOT_FOUND');input=Object.freeze(inputFor(route,url.searchParams));
   }catch{return err(res,400,'INVALID_REQUEST')}
   let initial,denied=false;
   const check=async(phase,operation=route.operation,requestInput=input,projection)=>{
     try{const a=await authorize(req,{operation,input:requestInput,phase,previous:initial??null,...(projection===undefined?{}:{projection})});
       if(!a||!literal(a.binding)||!scopeKeys.every(k=>literal(a.scope?.[k]))||a.scope.environment!==environment)throw Error('DENIED');
       if(initial&&(a.binding!==initial.binding||scopeKeys.some(k=>a.scope[k]!==initial.scope[k])))throw Error('DENIED');
       return a;
     }catch{denied=true;throw Error('DENIED')}
   };
   try{
     const first=await check('before');initial=Object.freeze({binding:first.binding,scope:Object.freeze(Object.fromEntries(scopeKeys.map(k=>[k,first.scope[k]])))});
     await assertAvailable({operation:route.operation,input});
     let raw,providerInput=input;const attemptedPaths=[];
     if(['lookup','name','selection'].includes(route.method)){
       const lookup=await getLookup(initial.scope);
       if(!lookup)throw Error('UNAVAILABLE');
       const q={...initial.scope,...input};
       raw=route.method==='lookup'?await lookup.resolve(q):route.method==='name'?await lookup.searchName({...initial.scope,name:input.q,limit:input.limit,...(input.matchFields===undefined?{}:{matchFields:input.matchFields})}):await lookup.verifySelection(q);
     }else{
       providerInput=input;
       const resolveMapping=async(canonicalId,variantId,operation)=>{
         const m=await mapTarget({operation,canonicalId,...(variantId===undefined?{}:{variantId}),authority:initial});
         if(!m||m.verified!==true||m.revision!==initial.scope.revision||m.canonicalId!==canonicalId||!id(m.providerId)||(variantId!==undefined&&m.variantId!==variantId))throw Error('UNAVAILABLE');
         return m.providerId;
       };
       if(route.targetId!==null)providerInput=Object.freeze({...input,id:await resolveMapping(input.id,input.variantId,route.operation)});
       if(route.method==='saleSearch'&&input.customerId!==undefined)providerInput=Object.freeze({...input,customerId:await resolveMapping(input.customerId,undefined,'sale.search.customer')});
       const sources=createSources({scope:initial.scope,beforeRequest:async path=>{await check('provider');if(captureRetrieval&&receiptOperations.includes(route.operation))attemptedPaths.push(path)}});
       raw=await sources[route.method](providerInput);
     }
     if(denied)throw Error('DENIED');
     await check('beforeAdmission');
     if(captureRetrieval&&receiptOperations.includes(route.operation)&&await captureRetrieval({operation:route.operation,input,providerInput,authority:initial,raw,attemptedPaths})!==true)throw Error('UNAVAILABLE');
     const admitted=await admit({operation:route.operation,input,raw,authority:initial});
     if(!admitted||admitted.verified!==true||admitted.revision!==initial.scope.revision||typeof admitted.complete!=='boolean'||typeof admitted.observedAt!=='string'||!Number.isFinite(Date.parse(admitted.observedAt))||new Date(admitted.observedAt).toISOString()!==admitted.observedAt)throw Error('UNAVAILABLE');
     const data=project(admitted.data,schemas[route.method]);
     verifyProjection(route.method,input,data,admitted.complete,initial.scope,admitted.observedAt);
     if(Buffer.byteLength(JSON.stringify(data),'utf8')>1024*1024)throw Error('RESPONSE_LIMIT');
     // Security must evaluate the exact returned canonical targets and fields,
     // not merely the original query. The in-process adapter forwards only the
     // metadata needed by its approved authority contract.
     const response={version:'hc.alpha.read/1',readOnly:true,revision:initial.scope.revision,complete:admitted.complete,observedAt:admitted.observedAt,data};
     const payload=JSON.stringify(response);
     const disclosure=JSON.parse(JSON.stringify({revision:response.revision,complete:response.complete,observedAt:response.observedAt,data}));
     await check('disclose',route.operation,input,disclosure);
     // Domain proof currentness, not another employee or policy decision.
     if(confirmDisclosure&&await confirmDisclosure({operation:route.operation,input,authority:initial,projection:JSON.parse(JSON.stringify(disclosure))})!==true)throw Error('UNAVAILABLE');
     // Trusted host classification only, after successful domain evidence checks.
     if(completeActivity&&await completeActivity({operation:route.operation,input})!==true)throw Error('UNAVAILABLE');
     // Current owner Security fence after asynchronous activity completion.
     if(confirmAuthority&&await confirmAuthority({operation:route.operation,input,authority:initial,projection:JSON.parse(JSON.stringify(disclosure))})!==true)throw Error('UNAVAILABLE');
     res.writeHead(200,noStore);return res.end(payload);
   }catch{
     // Only the trusted request-bound Security callback may classify authority failure.
     let failure;try{failure=authorityFailure?.()}catch{failure='UNAVAILABLE'}
     if(failure==='SESSION_REQUIRED')return err(res,401,'SESSION_REQUIRED');
     if(failure==='DENIED')return err(res,403,'FORBIDDEN');
     if(failure==='UNAVAILABLE')return err(res,503,'READ_UNAVAILABLE');
     return err(res,denied?403:503,denied?'FORBIDDEN':'READ_UNAVAILABLE');
   }
 };
}
