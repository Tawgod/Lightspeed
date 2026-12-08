// Register inside the existing HC-TOOL-AUTH/1 owner-local domain consumer.
// Only durable staged identifiers enter the shared writer, never a raw
// command, arbitrary provider path, approval claim or serialized lease.
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(x);
const unavailable=()=>({status:'UNAVAILABLE',retryAllowed:false});
export function createCoreCatalogWriterDomainRoute({buildAuthorizedInvoker}={}){
 if(typeof buildAuthorizedInvoker!=='function')throw TypeError('Existing authorized writer composition required');
 return Object.freeze({id:'core-products-writer',tool:'products',async run({session,request,token,resolveTool,input}={}){
  if(typeof session?.beginRequest!=='function'||typeof resolveTool!=='function'||resolveTool(request)!=='products')return {status:'DENIED',retryAllowed:false};
  if(!exact(input,['mode','requestId','batchId','originalRequestId'])||!['execute','reconcile','bulk','restore'].includes(input.mode)||
   (input.mode==='bulk'?(!key(input.batchId)||input.requestId!==null||input.originalRequestId!==null):
    (!key(input.requestId)||input.batchId!==null||(input.mode==='restore'?(!key(input.originalRequestId)||input.originalRequestId===input.requestId):input.originalRequestId!==null))))return {status:'INVALID_INPUT',retryAllowed:false};
  try{
   const invoker=buildAuthorizedInvoker({session,resolveTool});
   if(typeof invoker!=='function')return unavailable();
   // The existing invoker binds the opaque session and independently checks
   // every staged mode/effect, source revision, durable original and approval.
   const result=await invoker({request,token,invocation:structuredClone(input)});
   if(!result||result.retryAllowed!==false||!['verified','partial','unknown','conflict','revision_conflict'].includes(result.state)||result.state==='partial'&&input.mode!=='bulk')return unavailable();
   return {status:'AUTHORIZED',data:structuredClone(result)}
  }catch{return unavailable()}
 }})
}
