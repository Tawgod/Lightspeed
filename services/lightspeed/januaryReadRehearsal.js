// Server-owned rehearsal only. No route, environment loading, database or writer.
import {createLightspeedTransport} from './client.js';
import {createV10JanuaryReadProvider} from './januaryReadProvider.js';
import {createLightspeedCatalogRead} from './catalog.js';
import {createLightspeedCustomersRead} from './customers.js';
import {createLightspeedStoreCreditRead} from './storeCredit.js';
import {createLightspeedPurchaseOrdersRead} from './purchaseOrders.js';
import {createLightspeedSalesRead} from './sales.js';

const operations=Object.freeze({
 product:['id','sku','name','product_codes','supplier_code','product_suppliers','variant_parent_id','variant_options','price_excluding_tax','supply_price','version','updated_at'],
 inventory:['product_id','outlet_id','outlets','current_amount','available','quantity','version','updated_at'],
 catalog:['id','sku','name','product_codes','supplier_code','product_suppliers','variant_parent_id','variant_options','price_excluding_tax','supply_price','version','updated_at'],
 suppliers:['id','name','version','updated_at'],categories:['id','parent_id','name'],brands:['id','name'],tags:['id','name'],
 customer:['id','version','updated_at'],credit:['customer_id','amount','balance','currency','version','updated_at'],
 purchaseOrders:['id','status','supplier_id','outlet_id','version','updated_at'],
 purchaseOrder:['id','status','supplier_id','outlet_id','version','updated_at'],
 sale:['id','customer_id','line_items','status','version','updated_at']
});
const targetOps=new Set(['product','inventory','customer','credit','purchaseOrder','sale']);
const allowedErrors=new Set(['LIGHTSPEED_NETWORK','LIGHTSPEED_HTTP','LIGHTSPEED_RESPONSE','LIGHTSPEED_RESPONSE_JSON','LIGHTSPEED_INCOMPLETE_READ','LIGHTSPEED_PO_NOT_FOUND','REHEARSAL_REQUEST_CAP']);
const exactId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const text=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim()===x&&!/[\u0000-\u001f\u007f]/u.test(x);
const unwrap=x=>x&&typeof x==='object'&&Object.hasOwn(x,'data')?x.data:x;
function shape(data,fields){
 const rows=Array.isArray(data)?data:(data&&typeof data==='object'?[data]:[]);
 return {rowCount:rows.length,fields:Object.fromEntries(fields.map(f=>[f,{
   present:rows.filter(r=>r&&typeof r==='object'&&Object.hasOwn(r,f)).length,
   null:rows.filter(r=>r&&typeof r==='object'&&Object.hasOwn(r,f)&&r[f]===null).length
 }]))};
}
function errorSummary(e){return {code:allowedErrors.has(e?.code)?e.code:'UNAVAILABLE',httpStatus:Number.isInteger(e?.status)&&e.status>=400&&e.status<=599?e.status:null};}
// Fixed, server-selected plan. authorizeRead MUST be the approved central authority;
// a fixture callback is not operational authorization. No caller-facing mount.
export function createJanuaryReadRehearsal({domain,token,fetchImpl,scope,plan,authorizeRead,maxRequests=20,maxPages=3,maxRows=3000,clock=Date.now}={}){
 if(!['tenant','environment','location','sourceRef'].every(k=>text(scope?.[k]))||scope.environment!=='test'||typeof authorizeRead!=='function'||typeof clock!=='function'||!Array.isArray(plan)||plan.length<1||plan.length>12||!Number.isInteger(maxRequests)||maxRequests<1||maxRequests>60||!Number.isInteger(maxPages)||maxPages<1||maxPages>50||!Number.isInteger(maxRows)||maxRows<1||maxRows>50000)throw new TypeError('Explicit bounded test plan and central authority required');
 const bound=Object.freeze(Object.fromEntries(['tenant','environment','location','sourceRef'].map(k=>[k,scope[k]])));
 const tasks=plan.map(p=>{
   if(!p||!Object.hasOwn(operations,p.operation)||Object.keys(p).some(k=>!['operation','id'].includes(k))||(targetOps.has(p.operation)?!exactId(p.id):Object.hasOwn(p,'id')))throw new TypeError('Invalid fixed rehearsal operation');
   return Object.freeze({operation:p.operation,...(targetOps.has(p.operation)?{id:p.id}:{})});
 });
 const canonical=createLightspeedTransport({domain,token,...(fetchImpl===undefined?{}:{fetchImpl}),mutationsAllowed:false,readRetries:0});
 let used=false;
 return Object.freeze({async run(){
   if(used)throw new Error('Rehearsal is single use');used=true;
   let requests=0;
   const reports=[];
   for(const task of tasks){
     const failures=[];let calls=0,denied=false;
     const admit=async()=>{try{return await authorizeRead({scope:bound,operation:task.operation,targetId:task.id??null})===true}catch{return false}};
     const unavailable=(status)=>({operation:task.operation,status,requestCount:status==='DENIED'?0:calls,errors:status==='DENIED'?[]:[...failures],sourceRevisionVerified:false,coverageVerified:false,tenantVerified:false,outletVerified:false,observedAt:null});
     if(!await admit()){reports.push(unavailable('DENIED'));continue}
     const transport=Object.freeze({async request(path,options={}){
       if((options.method??'GET')!=='GET'||options.body!==undefined)throw new Error('Rehearsal is GET only');
       if(requests>=maxRequests){const e=Object.assign(new Error('Read budget exhausted'),{code:'REHEARSAL_REQUEST_CAP'});failures.push(errorSummary(e));throw e}
       if(!await admit()){denied=true;throw new Error('Current read denied')}
       // A detail read uses the existing PO reader's collection traversal; the
       // central authority must separately admit that collection scope.
       if(task.operation==='purchaseOrder'&&path.split('?')[0]==='/api/2026-04/purchase_orders'){
         let listAllowed=false;try{listAllowed=await authorizeRead({scope:bound,operation:'purchaseOrders',targetId:null})===true}catch{}
         if(!listAllowed){denied=true;throw new Error('Collection read denied')}
       }
       requests++;calls++;
       try{return await canonical.request(path,options)}catch(e){failures.push(errorSummary(e));throw e}
     }});
     try{
       const provider=createV10JanuaryReadProvider({transport,scope:bound,clock,maxPages,maxRows});
       const catalog=createLightspeedCatalogRead({transport});
       const customer=createLightspeedCustomersRead({transport});
       const credit=createLightspeedStoreCreditRead({transport});
       const po=createLightspeedPurchaseOrdersRead({transport});
       const sales=createLightspeedSalesRead({transport});
       let data,lines=null,status='OBSERVED';
       switch(task.operation){
         case 'product':case 'inventory':case 'catalog':{
           const r=task.operation==='product'?await provider.product(task.id):task.operation==='inventory'?await provider.quantities(task.id):await provider.catalog();
           status=r.status;data=r.data;break}
         case 'suppliers':case 'categories':case 'brands':case 'tags':data=await catalog[task.operation]();break;
         case 'customer':data=unwrap(await customer.get(task.id));if(data?.id!==task.id)status='INCOMPLETE';break;
         case 'credit':data=unwrap(await credit.get(task.id));if(!data||typeof data!=='object'||Array.isArray(data))status='INCOMPLETE';break;
         case 'purchaseOrders':data=await po.list();break;
         case 'purchaseOrder':{const r=await po.get(task.id);data=r.raw;lines=r.lines.map(l=>l.raw);if(data?.id!==task.id)status='INCOMPLETE';break}
         case 'sale':data=unwrap(await sales.get(task.id));if(data?.id!==task.id)status='INCOMPLETE';break;
       }
       if(denied||!await admit()){reports.push(unavailable('DENIED'));continue}
       if(status!=='OBSERVED'||data==null){reports.push(unavailable(status==='OBSERVED'?'INCOMPLETE':status));continue}
       reports.push({...unavailable('OBSERVED'),observedAt:clock(),shape:shape(data,operations[task.operation]),
         ...(lines===null?{}:{lineShape:shape(lines,['id','product_id','quantity','quantity_ordered','received_quantity','quantity_received','received_count','received','version','updated_at'])})});
     }catch(e){
       if(failures.length===0)failures.push(errorSummary(e));
       reports.push(unavailable(!denied&&await admit()?'UNAVAILABLE':'DENIED'));
     }
   }
   return {reports,requestCount:requests,admission:'NOT_ESTABLISHED'};
 }});
}
