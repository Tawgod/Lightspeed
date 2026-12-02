// Server-side consumer seam proposal only. Inject a Core/Security-owned admitted read port.
// No vendor transport, credentials, endpoints, mutation or production fallback.
const fields=['name','sku','supplier','category','brand','cost','price','codes'];
const kinds=new Set(['CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const text=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\x00-\x1f\x7f]/.test(x);
const money=x=>typeof x==='string'&&/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(x);
const cents=x=>{const [a,b='']=x.split('.');return BigInt(a)*100n+BigInt(b.padEnd(2,'0'))};
const identity=t=>t&&text(t.productId)&&Object.hasOwn(t,'variantId')&&(t.variantId===null||text(t.variantId));
const scopeMatches=(a,b)=>a?.tenant===b.tenant&&a?.environment===b.environment&&a?.outlet===b.outlet&&a?.sourceRef===b.sourceRef;
const equal=(a,b)=>a.productId===b.productId&&a.variantId===b.variantId;
const copy=x=>structuredClone(x);
function fail(message){throw Error(message)}
function project(raw,target,scope){
 if(raw?.status!=='ADMITTED'||raw.mode!=='actual-rehearsal'||!identity(raw)||!equal(raw,target)||!scopeMatches(raw.scope,scope)||!text(raw.revision)||raw.identityVerified!==true||raw.sourceRevisionVerified!==true||raw.readAuthorized!==true)fail('Actual product evidence unavailable or not admitted');
 const values={};
 for(const f of fields){const v=raw.fields?.[f];if(v?.status!=='VERIFIED'){values[f]={status:'UNKNOWN'};continue;}
  if(f==='cost'||f==='price'){if(!money(v.value)||!/^[A-Z]{3}$/.test(v.currency)||!text(v.basis)||(f==='cost'&&!text(v.supplierId)))fail('Invalid admitted monetary evidence');values[f]={status:'VERIFIED',value:v.value,currency:v.currency,basis:v.basis,...(f==='cost'?{supplierId:v.supplierId}:{})};}
  else if(f==='codes'){if(!Array.isArray(v.value)||v.complete!==true||v.value.some(c=>!c||!kinds.has(c.type)||!text(c.code)))fail('Incomplete code evidence');values[f]={status:'VERIFIED',value:v.value.map(c=>({type:c.type,code:c.code})),complete:true};}
  else if(['supplier','category','brand'].includes(f)){if(!v.value||!text(v.value.id)||!text(v.value.name))fail('Invalid reference evidence');values[f]={status:'VERIFIED',value:{id:v.value.id,name:v.value.name}};}
  else {if(!text(v.value))fail('Invalid text evidence');values[f]={status:'VERIFIED',value:v.value};}
 }
 const capabilities={};for(const f of ['price','cost']){const c=raw.capabilities?.[f];capabilities[f]={status:c?.status==='SUPPORTED'&&text(c.revision)?'SUPPORTED':'UNVERIFIED',revision:text(c?.revision)?c.revision:null};}
 return {mode:'actual-rehearsal',productId:raw.productId,variantId:raw.variantId,scope:copy(scope),revision:raw.revision,fields:values,capabilities};
}
export function createProductReadReview({readPort,scope}={}){
 if(!readPort||typeof readPort.lookup!=='function'||typeof readPort.readSelected!=='function'||!scope||!['tenant','environment','outlet','sourceRef'].every(k=>text(scope[k])))fail('Approved read port and server scope required');
 const bound={tenant:scope.tenant,environment:scope.environment,outlet:scope.outlet,sourceRef:scope.sourceRef};
 let current=null,proposal=null,generation=0;
 return Object.freeze({
 async lookup(query){const epoch=++generation;current=null;proposal=null;if(!query||!['exact','name'].includes(query.kind)||!text(query.value))fail('Valid search required');const r=await readPort.lookup({scope:copy(bound),kind:query.kind,value:query.value});if(epoch!==generation)fail('Selection changed; discard stale result');if(r?.mode!=='actual-rehearsal'||!scopeMatches(r.scope,bound)||!text(r.revision)||r.sourceRevisionVerified!==true||r.readAuthorized!==true||!['MATCHED','CANDIDATES','AMBIGUOUS','NO_MATCH','INCOMPLETE','UNAVAILABLE'].includes(r.status)||!Array.isArray(r.candidates)||r.candidates.some(c=>!identity(c)||!text(c.name)))fail('Shared lookup not admitted');if(['NO_MATCH','MATCHED'].includes(r.status)&&r.complete!==true)fail('Lookup incomplete');if(r.status==='MATCHED'&&r.candidates.length!==1)fail('Ambiguous lookup');return {status:r.status,candidates:r.candidates.map(c=>({productId:c.productId,variantId:c.variantId,name:c.name}))};},
 async select(target){const epoch=++generation;current=null;proposal=null;if(!identity(target))fail('Exact member required');const next=project(await readPort.readSelected({scope:copy(bound),productId:target.productId,variantId:target.variantId}),target,bound);if(epoch!==generation)fail('Selection changed; discard stale result');current=next;return copy(current);},
 stage(field,value){if(!current||!['price','cost'].includes(field)||!money(value))fail('Select an admitted member and enter exact nonnegative decimal; price/cost only');const old=current.fields[field],cap=current.capabilities[field];if(old.status!=='VERIFIED'||cap.status!=='SUPPORTED')fail('Field or capability not verified');if(cents(old.value)===cents(value))fail('No monetary change');generation++;proposal={mode:'actual-rehearsal',status:'PREVIEW_ONLY',executionEnabled:false,productId:current.productId,variantId:current.variantId,scope:copy(bound),revision:current.revision,field,original:copy(old),proposed:{...copy(old),value},capability:copy(cap),authorizationRequirements:['catalog.product.read','catalog.product.update','catalog.product.update.execute',field==='price'?'catalog.product.price.modify':'catalog.product.cost.modify'],ownerApproval:'REQUIRED',restoration:{value:old.value,requiresFreshRead:true,requiresSeparateApproval:true},executionRequirements:['server-derived actor and current scope','specific Owner-approved intent','durable idempotency and audit','independent readback','manual unknown-effect reconciliation']};return copy(proposal);},
 undo(){generation++;proposal=null;},
 review(){return proposal?copy(proposal):null;},
 async revalidate(){if(!proposal)fail('No proposal');const epoch=generation,p=copy(proposal);try{const fresh=project(await readPort.readSelected({scope:copy(bound),productId:p.productId,variantId:p.variantId}),p,bound);if(epoch!==generation)fail('Proposal changed; discard stale result');if(fresh.revision!==p.revision||JSON.stringify(fresh.fields[p.field])!==JSON.stringify(p.original)||JSON.stringify(fresh.capabilities[p.field])!==JSON.stringify(p.capability))fail('Product or capability changed; select and review again');return copy(p);}catch(e){if(epoch===generation){current=null;proposal=null;generation++;}throw e;}}
 });
}
