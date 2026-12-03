import {projectUnifiedOrderRows} from '../special-orders-unified-list.mjs';
// Feature-specific server boundary. Security/Core supply trusted admission and
// a scoped read-only snapshot from the existing Orders tables. No legacy
// server, database startup, provider client, credentials, workers or writes.
const maxRows=2000;
const revision=x=>typeof x==='string'&&x.length>0&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));};
const fn=x=>typeof x==='function';
export function createOrdersServiceHandler({enabled=false,verifyCommissioning,admitListRead,clock=()=>Date.now()}={}){
 if(typeof enabled!=='boolean'||!fn(clock)||enabled&&(!fn(verifyCommissioning)||!fn(admitListRead)))throw TypeError('Reviewed Orders service ports required');
 const ready=async()=>{try{return enabled&&await verifyCommissioning()===true}catch{return false}};
 return async(req,res)=>{
  const path=req.url;
  if(req.method!=='GET')return send(res,405,{error:'METHOD_NOT_ALLOWED'});
  if(path==='/healthz')return send(res,200,{service:'special-orders',runtime:enabled?'configured':'disabled'});
  if(path==='/readyz'){const ok=await ready();return send(res,ok?200:503,{status:ok?'ready':'unavailable'});}
  if(path!=='/api/orders/unified-list')return send(res,404,{error:'NOT_FOUND'});
  if(!await ready())return send(res,503,{error:'READ_UNAVAILABLE'});
  let lease;try{lease=await admitListRead(req)}catch{return send(res,503,{error:'READ_UNAVAILABLE'});}
  if(!lease||lease.status!=='ADMITTED')return send(res,lease?.status==='DENIED'?403:401,{error:lease?.status==='DENIED'?'FORBIDDEN':'SESSION_REQUIRED'});
  if(!revision(lease.revision)||!fn(lease.checkCurrent)||!fn(lease.readRows))return send(res,503,{error:'READ_UNAVAILABLE'});
  const scopeRevision=lease.revision;
  const current=async()=>{try{return lease.revision===scopeRevision&&await ready()&&await lease.checkCurrent()===true&&lease.revision===scopeRevision}catch{return false}};
  if(!await current())return send(res,401,{error:'SESSION_REQUIRED'});
  let value,observedAt;
  try{
   // The owner-bound read port must prove scope/identity and completeness;
   // a row-limit overflow is not a complete list or zero outstanding orders.
   const snapshot=await lease.readRows({limit:maxRows+1});
   if(snapshot?.revision!==scopeRevision||snapshot?.complete!==true||!utc(snapshot.observedAt)||!Array.isArray(snapshot.rows)||snapshot.rows.length>maxRows)throw Error('Unverified snapshot');
   const now=clock(),age=now-Date.parse(snapshot.observedAt);
   if(!Number.isFinite(now)||age<0||age>60000)throw Error('Expired observation');
   value=projectUnifiedOrderRows(snapshot.rows);observedAt=snapshot.observedAt;
   // Never disclose unexpected object-valued fields from legacy data.
   const label=x=>typeof x==='string'&&x.length<=2000;
   if(value.some(x=>!label(x.customerName)||!label(x.itemName)||!(x.sku===null||label(x.sku))||!label(x.status)||!(x.allocationStatus===null||label(x.allocationStatus))))throw Error('Invalid list projection');
  }catch{return send(res,503,{error:'READ_UNAVAILABLE'});}
  if(!await current())return send(res,401,{error:'SESSION_REQUIRED'});
  const age=clock()-Date.parse(observedAt);if(!Number.isFinite(age)||age<0||age>60000)return send(res,503,{error:'READ_UNAVAILABLE'});
  return send(res,200,{revision:scopeRevision,coverage:'COMPLETE',observedAt,value});
 };
}
