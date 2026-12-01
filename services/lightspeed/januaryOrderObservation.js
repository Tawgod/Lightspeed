// Bounded producer for existing Core raw readers. No network or authority store.
// The host supplies independently captured request receipt and current identity
// mapping. No receipt synthesized from raw, clock, or query. Test-only candidate.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const dec=x=>typeof x==='string'&&/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const keys=['tenant','environment','location','sourceRef','revision'];
const scopeEq=(a,b)=>obj(a)&&obj(b)&&Object.keys(a).length===keys.length&&Object.keys(b).length===keys.length&&keys.every(k=>text(a[k])&&a[k]===b[k]);
const fail=()=>{throw Error('Independent customer observation unavailable')};
const req=x=>{if(!x)fail()};
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const snap=x=>freeze(structuredClone(x));
const unique=(rows,key)=>Array.isArray(rows)&&rows.length<=500&&rows.every(x=>id(x?.[key]))&&new Set(rows.map(x=>x[key])).size===rows.length;
const unwrap=x=>{const row=obj(x)&&Object.hasOwn(x,'data')?x.data:x;req(obj(row));return row};
function parent(row,key,nested){const a=[];if(Object.hasOwn(row,key))a.push(row[key]);if(Object.hasOwn(row,nested)){const n=row[nested];req(n===null||obj(n)&&Object.hasOwn(n,'id'));a.push(n===null?null:n.id)}req(a.length&&a.every(x=>x===null||id(x))&&new Set(a).size===1);return a[0]}
const ops=new Set(['customer.search','customer.read','customer.credit','sale.search','sale.read','fulfillment.read']);
export function createJanuaryOrderObservation({fingerprint,readReceipt,resolveCanonical,readSaleLines,clock=Date.now,maxAgeMs=300000}={}){
 req([fingerprint,readReceipt,resolveCanonical,readSaleLines,clock].every(f=>typeof f==='function')&&Number.isSafeInteger(maxAgeMs)&&maxAgeMs>0&&maxAgeMs<=3600000);
 return async function readObservation(q){
  const {operation,input,raw,rawDigest,scope}=snap(q);req(ops.has(operation)&&scope?.environment==='test'&&scopeEq(scope,scope)&&fingerprint(raw)===rawDigest);
  const receipt=snap(await readReceipt({operation,input,rawDigest,scope}));
  // Receipt comes from existing trusted capture, must attest the actual bytes,
  // exact query/tenant, source revision, effective observation time and coverage.
  req(receipt?.verified===true&&receipt.operation===operation&&scopeEq(receipt.scope,scope)&&receipt.rawDigest===rawDigest&&fingerprint(receipt.input)===fingerprint(input)&&text(receipt.sourceRevision)&&utc(receipt.observedAt)&&typeof receipt.complete==='boolean');
  const now=clock(),observed=Date.parse(receipt.observedAt);req(Number.isFinite(now)&&observed<=now&&now-observed<=maxAgeMs);
  const canonical=async(type,providerId)=>{req(id(providerId));const x=snap(await resolveCanonical({type,providerId,scope}));req(x?.verified===true&&x.type===type&&x.providerId===providerId&&id(x.canonicalId)&&scopeEq(x.scope,scope));return x.canonicalId};
  const customer=async row=>{req(id(row.id)&&text(row.name));return {customerId:await canonical('customer',row.id),name:row.name}};
  const sale=async row=>{req(id(row.id));const p=parent(row,'customer_id','customer');const status=row.status??row.state;req(text(status));return {saleId:await canonical('sale',row.id),customerId:p===null?null:await canonical('customer',p),status}};
  let data,complete=receipt.complete;
  if(operation==='customer.read'){
   data=await customer(unwrap(raw));req(data.customerId===input.id);
  }else if(operation==='customer.search'){
   req(unique(raw,'id')&&Number.isInteger(input.limit)&&raw.length<=input.limit);data=[];for(const row of raw)data.push(await customer(row));req(unique(data,'customerId'));
   // A candidate search is not evidence of unique identity even if exhausted.
  }else if(operation==='customer.credit'){
   const row=unwrap(raw),p=parent(row,'customer_id','customer');const customerId=await canonical('customer',p);req(customerId===input.id);
   if(Object.hasOwn(row,'amount')&&Object.hasOwn(row,'balance'))req(row.amount===row.balance);
   // Only the established amount/currency fields; no assumed currency or alias.
   if(dec(row.amount)&&/^[A-Z]{3}$/.test(row.currency)&&receipt.balanceBasis==='balance'&&complete){data={customerId,balanceStatus:'VERIFIED',balance:{amount:row.amount,currency:row.currency,basis:'balance'}}}
   else {complete=false;data={customerId,balanceStatus:'UNKNOWN',balance:null}}
  }else if(operation==='sale.search'){
   req(unique(raw,'id')&&Number.isInteger(input.limit)&&raw.length<=input.limit);data=[];
   for(const row of raw){const s=await sale(row);const state=row.state??row.status;req(text(state));const invoiceNumber=Object.hasOwn(row,'invoice_number')?row.invoice_number:null;req(invoiceNumber===null||text(invoiceNumber));req((input.customerId===undefined||s.customerId===input.customerId)&&(input.invoiceNumber===undefined||invoiceNumber===input.invoiceNumber)&&(input.state===undefined||state===input.state&&[row.state,row.status].filter(x=>x!=null).every(x=>x===input.state)));data.push({...s,state,invoiceNumber})}req(unique(data,'saleId'));
  }else if(operation==='sale.read'){
   const row=unwrap(raw);data=await sale(row);req(data.saleId===input.id);
   // Core's current sale reader does not establish line/variant/unit semantics.
   // Require separately admitted line proof bound to the same raw receipt.
   const lineProof=snap(await readSaleLines({scope,providerSaleId:row.id,rawDigest,sourceRevision:receipt.sourceRevision}));
   req(lineProof?.verified===true&&scopeEq(lineProof.scope,scope)&&lineProof.providerSaleId===row.id&&lineProof.rawDigest===rawDigest&&lineProof.sourceRevision===receipt.sourceRevision&&typeof lineProof.complete==='boolean'&&unique(lineProof.lines,'lineId'));
   complete=complete&&lineProof.complete;data={...data,lines:lineProof.lines};
  }else{
   req(unique(raw,'id'));data=[];
   for(const r of raw){req(obj(r.raw)&&r.raw.id===r.id);const p=parent(r.raw,'sale_id','sale');const saleId=await canonical('sale',p);req(saleId===input.id&&r.saleId===p);const status=r.raw.status??r.raw.state;req(text(status)&&r.state===status);data.push({fulfillmentId:r.id,saleId,status,pickedUpQuantity:null,unit:null})}
   // Current reader is single-page and does not establish pickup quantities.
   complete=false;
  }
  return snap({verified:true,scope,operation,input,rawDigest,sourceRevision:receipt.sourceRevision,observedAt:receipt.observedAt,complete,data});
 };
}
