// Consumer-side read projection only. Uses the published Core hc.alpha.read/1 envelope.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const decimal=x=>typeof x==='string'&&/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x);
const unavailable=()=>({status:'UNAVAILABLE',rows:[],executionEnabled:false});
function envelope(value){
 return value?.version==='hc.alpha.read/1'&&value.readOnly===true&&literal(value.revision)&&
 typeof value.complete==='boolean'&&utc(value.observedAt)&&Object.hasOwn(value,'data')&&!Object.hasOwn(value,'error');
}
export function reviewCustomerSearch(value){
 if(!envelope(value)||!Array.isArray(value.data)||value.data.length>500)return unavailable();
 const seen=new Set(),rows=[];
 for(const row of value.data){
  if(!id(row?.customerId)||seen.has(row.customerId)||!literal(row.name))return unavailable();
  seen.add(row.customerId);rows.push({customerId:row.customerId,displayName:row.name});
 }
 return {status:value.complete?'READY':'INCOMPLETE',revision:value.revision,rows,executionEnabled:false};
}
export function reviewSaleSearch(value,customerId,revision){
 if(!id(customerId)||!literal(revision)||!envelope(value)||value.revision!==revision||!Array.isArray(value.data)||value.data.length>500)return unavailable();
 const seen=new Set(),rows=[];
 for(const row of value.data){
  if(!id(row?.saleId)||row.customerId!==customerId||seen.has(row.saleId)||!literal(row.invoiceNumber)||!literal(row.state)||!literal(row.status))return unavailable();
  seen.add(row.saleId);rows.push({saleId:row.saleId,customerId,invoiceNumber:row.invoiceNumber,state:row.state,status:row.status});
 }
 return {status:value.complete?'READY':'INCOMPLETE',revision,rows,executionEnabled:false};
}
export function reviewCredit(value,customerId,revision){
 const unknown={status:'UNAVAILABLE',amount:null,currency:null};
 if(!id(customerId)||!literal(revision)||!envelope(value)||value.revision!==revision)return unknown;
 const row=value.data;
 if(row?.customerId!==customerId||!literal(row.sourceRevision)||!utc(row.observedAt))return unknown;
 if(row.balanceStatus==='VERIFIED'&&value.complete&&decimal(row.balance?.amount)&&/^[A-Z]{3}$/.test(row.balance?.currency??'')&&literal(row.balance?.basis))
 return {status:'VERIFIED',amount:row.balance.amount,currency:row.balance.currency};
 if(!value.complete&&row.balance===null&&row.balanceStatus==='UNKNOWN')return {...unknown,status:'UNKNOWN'};
 return unknown;
}
// No inference from order header, total ordered quantity or sale-level pickup quantity.
export function reviewSaleLines(value,{customerId,saleId,revision}={}){
 if(!id(customerId)||!id(saleId)||!literal(revision)||!envelope(value)||value.revision!==revision)return unavailable();
 const row=value.data;
 if(row?.saleId!==saleId||row.customerId!==customerId||!literal(row.sourceRevision)||!utc(row.observedAt)||!Array.isArray(row.lines)||row.lines.length>500)return unavailable();
 const seen=new Set(),rows=[];
 for(const line of row.lines){
  if(!id(line?.lineId)||seen.has(line.lineId)||!id(line.productId)||!(line.variantId===null||id(line.variantId))||
   !(line.quantity===null||decimal(line.quantity)&&!line.quantity.startsWith('-'))||!literal(line.unit)||
   (value.complete&&line.quantity===null))return unavailable();
  seen.add(line.lineId);
  rows.push({lineId:line.lineId,productId:line.productId,variantId:line.variantId,quantity:line.quantity,unit:line.unit,fulfilled:null,outstanding:null});
 }
 return {status:'REVIEW_ONLY',revision,rows,executionEnabled:false};
}
