// Scanner review projection + server-only staged-key consumer. Not a staging store or authorization.
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(x);
const literal=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const decimal=x=>typeof x==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(x)&&String(Number(x))===(x.includes('.')?x.replace(/0+$/,'').replace(/\.$/,''):x);
export function reviewScannerCatalogFields(fields,{create=false,standalone=false,priceBasis}={}){
 if(!fields||Object.getPrototypeOf(fields)!==Object.prototype)throw TypeError('Invalid review fields');
 const desired={},reviewOnly=[];
 for(const [field,value] of Object.entries(fields)){
  if(standalone&&(['name','sku'].includes(field)&&literal(value)||field==='retail'&&decimal(value)&&['excluding_tax','including_tax'].includes(priceBasis)))desired[field]=value;
  else reviewOnly.push({field,reason:'Unsupported or unverified value'});
 }
 const ready=standalone&&Object.keys(desired).length>0&&(!create||Object.hasOwn(desired,'name')&&Object.hasOwn(desired,'sku'));
 return {status:ready?'REVIEW_SUPPORTED_FIELDS':'REVIEW_REQUIRED',desired,reviewOnly,approvalRequired:true};
}
// Only host code invokes this after independently staging the exact approved
// catalog intent. Context is server-derived; no browser grants or raw payloads.
export function createScannerStagedWriter({writer,context}={}){
 if(!writer||typeof writer.execute!=='function'||typeof writer.reconcile!=='function'||typeof writer.restore!=='function'||!context)throw TypeError('Shared writer and host context required');
 const denied=()=>({state:'undisclosed',retryAllowed:false});
 async function invoke(mode,requestId,originalRequestId){
  if(!key(requestId)||mode==='restore'&&(!key(originalRequestId)||originalRequestId===requestId))return denied();
  const q={context,domain:'catalog',requestId,...(mode==='restore'?{originalRequestId}:{})};
  try{
   const r=await writer[mode](q);
   if(!['verified','undisclosed','unknown','conflict','revision_conflict'].includes(r?.state)||r.retryAllowed!==false)return {state:'unknown',retryAllowed:false};
   return {state:r.state,retryAllowed:false,...(r.state==='verified'&&Object.hasOwn(r,'result')?{result:r.result}:{})};
  }catch{return {state:'unknown',retryAllowed:false};}
 }
 return Object.freeze({execute:requestId=>invoke('execute',requestId),reconcile:requestId=>invoke('reconcile',requestId),restore:(requestId,originalRequestId)=>invoke('restore',requestId,originalRequestId)});
}
