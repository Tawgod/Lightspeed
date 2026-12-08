// Orders consumer of the existing shared writer. Host-provided, independently
// admitted staged keys only. No alternate provider, transaction engine or grant.
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(v);
const exact=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const deny=()=>({state:'undisclosed',retryAllowed:false});
const unknown=()=>({state:'unknown',retryAllowed:false});
const domains=Object.freeze({productCreate:'catalog',productEdit:'catalog',customerCreate:'customerSales',customerEdit:'customerSales',orderCreate:'customerSales',orderEdit:'customerSales',orderCancel:'customerSales',preorderAllocate:'customerSales',fulfillment:'customerSales'});
// readAdmittedStage is an existing owner's immutable intent reader, NOT a
// caller-supplied classification. Shared writer still checks actual grants/effects.
export function createOrdersSharedWriterConsumer({writer,readAdmittedStage,confirmCurrent}={}){
 if(typeof writer?.execute!=='function'||typeof writer?.reconcile!=='function'||typeof readAdmittedStage!=='function'||typeof confirmCurrent!=='function')throw TypeError('Shared writer and staged owner admission required');
 const invoke=async(mode,{context,operation,request}={})=>{
  if(!Object.hasOwn(domains,operation)||!exact(request,['requestId'])||!key(request.requestId))return deny();
  const domain=domains[operation],requestId=request.requestId;
  const q={context,operation,domain,requestId,mode};
  let proof;
  try{
   proof=structuredClone(await readAdmittedStage(q));
   if(!exact(proof,['verified','domain','operation','requestId','digest'])||proof.verified!==true||proof.domain!==domain||proof.operation!==operation||proof.requestId!==requestId||typeof proof.digest!=='string'||!/^[a-f0-9]{64}$/.test(proof.digest)||await confirmCurrent({...q,digest:proof.digest,stage:'before'})!==true)return deny();
  }catch{return deny()}
  let result;try{result=await writer[mode]({context,domain,requestId})}catch{return unknown()}
  try{if(await confirmCurrent({...q,digest:proof.digest,stage:'disclose'})!==true)return deny()}catch{return deny()}
  if(result?.retryAllowed!==false||!['verified','undisclosed','unknown','conflict','revision_conflict'].includes(result.state))return unknown();
  if(result.state!=='verified')return {state:result.state,retryAllowed:false};
  // Owner result is an authorized shared projection, not a guessed receipt.
  if(!Object.hasOwn(result,'result'))return unknown();
  try{return {state:'verified',retryAllowed:false,result:structuredClone(result.result)}}catch{return unknown()}
 };
 return Object.freeze({execute:input=>invoke('execute',input),reconcile:input=>invoke('reconcile',input)});
}
// Compose into the customerSales registry alongside the existing customer/sales
// operations. A trusted stage reader identifies exact operation; only the narrow
// C6 adapter handles orderCreate/Edit/Cancel. Other effects remain owner's ports.
export function createOrdersC6StageBridge({c6,readAdmittedStage}={}){
 if(typeof c6?.run!=='function'||typeof readAdmittedStage!=='function')throw TypeError('Existing C6 and staged intent reader required');
 return Object.freeze({async run({context,request}={}){
  if(!exact(request,['requestId'])||!key(request.requestId))return deny();
  let proof;
  try{proof=await readAdmittedStage({context,domain:'customerSales',requestId:request.requestId,mode:'execute'})}catch{return deny()}
  if(!exact(proof,['verified','domain','operation','requestId','digest'])||proof.verified!==true||proof.domain!=='customerSales'||proof.requestId!==request.requestId||!['orderCreate','orderEdit','orderCancel'].includes(proof.operation)||typeof proof.digest!=='string'||!/^[a-f0-9]{64}$/.test(proof.digest))return deny();
  // C6 resolves and checks the original immutable command and actual authority.
  try{return await c6.run(proof.operation,{context,request:{key:request.requestId}})}catch{return unknown()}
 }});
}
