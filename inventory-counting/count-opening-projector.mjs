// Protected, counted-only opening review. Use the existing Inventory reducer.
// The host supplies distinct current view/export authority and Core final head fences.
// No stock baseline, pricing, provider write, fixture or local storage fallback.
const id=x=>typeof x==='string'&&x.length>0&&x.length<=512&&x.trim()===x&&!/[\u0000-\u001f\u007f]/u.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const need=(ok,code='COUNT_OPENING_UNAVAILABLE')=>{if(!ok)throw Error(code)};
const quantity=x=>typeof x==='string'&&/^\d{1,30}(?:\.\d{1,6})?$/.test(x)&&/[1-9]/.test(x);
const units=x=>{const [a,b='']=x.split('.');return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'))};
const decimal=x=>{const s=x.toString().padStart(7,'0');return s.slice(0,-6)+'.'+s.slice(-6)};
const pair=x=>x&&id(x.productId)&&(x.variantId===null||id(x.variantId));
const status=new Set(['AMBIGUOUS','NO_MATCH','INCOMPLETE','INACTIVE','PENDING','UNAVAILABLE']);
const cell=x=>{if(x==null)return '';let s=String(x);if(/^[\s]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
export function createCountOpeningProjector({consolidate,applicationManifest,request,exportLimits}={}){
 need(typeof consolidate==='function'&&typeof applicationManifest==='function');
 const isExport=request?.mode==='csv';
 if(isExport){
  need(exact(request,['mode','expectedRevision'])&&rev(request.expectedRevision)&&exact(exportLimits,['maxRows','maxBytes'])&&Number.isSafeInteger(exportLimits.maxRows)&&exportLimits.maxRows>=1&&exportLimits.maxRows<=100000&&Number.isSafeInteger(exportLimits.maxBytes)&&exportLimits.maxBytes>=1&&exportLimits.maxBytes<=32*1024*1024);
 }else{
  need(exact(request,['mode','query','limit','offset','expectedRevision'])&&request.mode==='page'&&typeof request.query==='string'&&request.query.length<=512&&Number.isSafeInteger(request.limit)&&request.limit>=1&&request.limit<=100&&rev(request.offset)&&request.offset<=Number.MAX_SAFE_INTEGER-request.limit-1&&(request.expectedRevision===null?request.offset===0:rev(request.expectedRevision)));
 }
 const options={...request},limits=isExport?{...exportLimits}:null;
 return async function project({tenant,sessionId,outletId,state,revision:headRevision}={}){
  need([tenant,sessionId,outletId].every(id)&&state?.tenant===tenant&&state.sessionId===sessionId&&state.outletId===outletId&&rev(state.revision)&&rev(headRevision)&&headRevision===state.revision+1&&['open','finalized'].includes(state.state));
  need(options.expectedRevision===null||options.expectedRevision===state.revision,'COUNT_OPENING_CHANGED');
  const frozen=state.state==='finalized',manifest=frozen?applicationManifest(state):null;
  if(frozen)need(manifest?.executable===false&&manifest.retryAllowed===false&&manifest.manifest?.revision===state.revision&&manifest.manifest.sessionId===sessionId&&manifest.manifest.outletId===outletId&&manifest.manifest.tenant===tenant&&id(manifest.manifest.catalogScope?.revision));
  const result=consolidate(state);need(result?.sessionId===sessionId&&result.revision===state.revision&&Array.isArray(result.items)&&Array.isArray(result.unresolved));
  const seen=new Set();let total=0n;
  const rows=result.items.map(r=>{need(pair(r)&&id(r.name)&&quantity(r.counted));const k=JSON.stringify([r.productId,r.variantId]);need(!seen.has(k));seen.add(k);total+=units(r.counted);return {productId:r.productId,variantId:r.variantId,sku:null,name:r.name,counted:r.counted,unitCost:null,countedValue:null}});
  const unresolved=result.unresolved.map(r=>{need(id(r.entryId)&&quantity(r.quantity)&&status.has(r.status)&&(r.identifier===null||typeof r.identifier==='string'));return {entryId:r.entryId,identifier:r.identifier,quantity:r.quantity,status:r.status}});
  const meta={sessionId,outletId,revision:state.revision,state:state.state,catalogRevision:manifest?.manifest.catalogScope.revision??null,mode:'committed-count-only',matchedUnits:decimal(total),matchedProducts:rows.length,unknownCostProducts:rows.length,knownValue:null,unresolvedCount:unresolved.length,executable:false};
  if(isExport){
   need(rows.length+unresolved.length<=limits.maxRows,'COUNT_EXPORT_LIMIT');
   const line=(kind,values)=>[kind,sessionId,state.revision,meta.catalogRevision,meta.mode,...values].map(cell).join(',');
   const csv=['kind,session,revision,catalog_revision,mode,product_id,variant_id,sku,name,counted,unit_cost_usd,counted_value_usd,status,identifier,entry_id',...rows.map(r=>line('product',[r.productId,r.variantId,null,r.name,r.counted,null,null,frozen?'frozen-count':'open-count',null,null])),...unresolved.map(r=>line('unresolved',[null,null,null,null,r.quantity,null,null,r.status,r.identifier,r.entryId]))].join('\r\n')+'\r\n';
   need(Buffer.byteLength(csv,'utf8')<=limits.maxBytes,'COUNT_EXPORT_LIMIT');return {...meta,csv};
  }
  const q=options.query.toLowerCase(),matches=r=>!q||[r.productId,r.variantId,r.name,r.identifier,r.entryId,r.status].some(x=>typeof x==='string'&&x.toLowerCase().includes(q));
  const list=[...rows.filter(matches).map(value=>({kind:'product',value})),...unresolved.filter(matches).map(value=>({kind:'unresolved',value}))],page=list.slice(options.offset,options.offset+options.limit);
  return {...meta,rows:page.filter(r=>r.kind==='product').map(r=>r.value),unresolved:page.filter(r=>r.kind==='unresolved').map(r=>r.value),filteredRows:list.length,nextOffset:options.offset+options.limit<list.length?options.offset+options.limit:null};
 };
}
