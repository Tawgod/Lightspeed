import {projectUnifiedOrderRows} from './special-orders-unified-list.mjs';
// Proposed exact route/operation for review by Security and Core. Register
// only in HC Secure's owner-local createReadConsumer, after approved ingress.
// No identity, transport, pool, permission issuer or direct provider access.
export const ordersListContract=Object.freeze({id:'orders.unified-list',tool:'orders',operation:'orders.list.read',path:'/api/hc/v1/orders/unified-list'});
const exact=(o,k)=>o!==null&&typeof o==='object'&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const label=x=>typeof x==='string'&&x.length<=2000;
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const key=(t,i)=>JSON.stringify([t,i]);
const max=2000;
function membership(scope,revision){
 if(!exact(scope,['revision','complete','keys'])||scope.revision!==revision||scope.complete!==true||!Array.isArray(scope.keys)||scope.keys.length>max)throw Error('Unverified Orders scope');
 const m=new Map();
 for(const r of scope.keys){
  if(!exact(r,['sourceType','sourceId','localCustomerId','localProductId'])||!['special-order','preorder-request'].includes(r.sourceType)||!id(r.sourceId)||!id(r.localCustomerId)||!(r.localProductId===null||id(r.localProductId)))throw Error('Unverified Orders identity');
  const k=key(r.sourceType,r.sourceId);if(m.has(k))throw Error('Duplicate Orders scope');m.set(k,r);
 }
 return m;
}
export function createOrdersListReadRoute({authorize,readSnapshot,clock=Date.now}={}){
 if(![authorize,readSnapshot,clock].every(f=>typeof f==='function'))throw TypeError('Approved Orders resource grant and snapshot ports required');
 const {id:routeId,tool,operation}=ordersListContract;
 return Object.freeze({
  id:routeId,tool,operation,
  decode(input){return exact(input,[])?{}:null},
  async authorize(ctx,policy){
   // The domain owner must independently authorize complete source membership;
   // a tool assignment or operation name alone never establishes that scope.
   const decision=await authorize(ctx,policy);
   if(decision?.allowed!==true)return decision;
   membership(decision.scope,ctx.revision);
   return decision;
  },
  async read(ctx,scope){
   membership(scope,ctx.revision);
   return readSnapshot({context:ctx,scope,limit:max+1});
  },
  project(ctx,scope,snapshot){
   const expected=membership(scope,ctx.revision);
   if(!exact(snapshot,['revision','complete','observedAt','rows'])||snapshot.revision!==ctx.revision||snapshot.complete!==true||!utc(snapshot.observedAt)||!Array.isArray(snapshot.rows)||snapshot.rows.length!==expected.size)throw Error('Incomplete Orders snapshot');
   const observedAt=snapshot.observedAt,age=clock()-Date.parse(observedAt);
   if(!Number.isFinite(age)||age<0||age>60000)throw Error('Expired Orders snapshot');
   const seen=new Set();
   for(const row of snapshot.rows){
    const k=key(row?.source_type,row?.source_id),e=expected.get(k);
    if(!e||seen.has(k)||row.local_customer_id!==e.localCustomerId||row.local_product_id!==e.localProductId)throw Error('Orders membership changed');
    seen.add(k);
   }
   const value=projectUnifiedOrderRows(snapshot.rows);
   if(value.some(x=>!label(x.customerName)||!label(x.itemName)||!label(x.status)||!(x.sku===null||label(x.sku))||!(x.allocationStatus===null||label(x.allocationStatus))))throw Error('Invalid Orders projection');
   return {revision:ctx.revision,coverage:'COMPLETE',observedAt,value};
  }
 });
}
// Exact response mapping for the trusted server router, after execute().
// No browser-supplied route ID, lease, bearer or arbitrary proxy.
export function mapOrdersListReadResult(result,{clock=Date.now}={}){
 const status=result?.status;
 if(status==='AUTHORIZED'){
  const b=result.data;
  const age=utc(b?.observedAt)?clock()-Date.parse(b.observedAt):NaN;
  if(b?.coverage==='COMPLETE'&&typeof b.revision==='string'&&Array.isArray(b.value)&&b.value.length<=max&&Number.isFinite(age)&&age>=0&&age<=60000)return {status:200,body:b};
 }
 const code=status==='SESSION_REQUIRED'?401:status==='DENIED'?403:status==='INVALID_INPUT'?400:503;
 return {status:code,body:{error:code===401?'SESSION_REQUIRED':code===403?'FORBIDDEN':code===400?'INVALID_INPUT':'READ_UNAVAILABLE'}};
}
