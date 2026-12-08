// Local-only registration for HC-TOOL-AUTH/1 createDomainConsumer.
// Neither bearer nor request lease leaves the Security owner closure.
// The trusted router authenticates the service transport before execute().
import {createAlphaRuntime} from './alphaRuntime.js';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const unavailable=()=>({status:'UNAVAILABLE'});
export function createCoreProductDomainRoute({createPorts}={}){
 if(typeof createPorts!=='function')throw TypeError('Canonical owner ports required');
 return Object.freeze({id:'core.products.detail',tool:'products',async run({session,request,token,resolveTool,input}={}){
  if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==2||!Object.hasOwn(input,'id')||!Object.hasOwn(input,'variantId')||!id(input.id)||!(input.variantId===null||id(input.variantId)))return {status:'INVALID_INPUT'};
  if(typeof session?.beginRequest!=='function'||typeof resolveTool!=='function'||resolveTool(request)!=='products')return {status:'DENIED'};
  try{
   // Internal route adapter only; preserve the exact opaque Security request
   // and credential when entering the already-bound domain lease.
   const req=Object.freeze({method:'GET',url:'/api/hc/v1/products/'+encodeURIComponent(input.id)+'?variantId='+encodeURIComponent(input.variantId??'')});
   const facade=Object.freeze({verify:async()=>({status:'UNAVAILABLE'}),beginRequest:(r,t)=>r===req&&t===token?session.beginRequest(request,token):unavailable()});
   const ports=await createPorts({request});
   const reads=await ports.buildProtectedReads({session:facade,resolveTool:r=>r===req?resolveTool(request):null,readSessionToken:r=>r===req?token:null,operations:['product.read']});
   if(reads.requireFinalAuthority!==true||typeof reads.classifyActivity!=='function')return unavailable();
   const handler=createAlphaRuntime({enabled:true,environment:'test',releaseOperations:['product.read'],protectedReads:{...reads,classifyActivity:(r,q)=>r===req?reads.classifyActivity(request,q):null}});
   let status,body;
   const res={writeHead(s){status=s;return this},end(b){body=b}};
   await handler(req,res);
   if(status===200&&typeof body==='string'&&Buffer.byteLength(body)<=1024*1024){
    const result=JSON.parse(body);
    if(result.version==='hc.alpha.read/1'&&result.readOnly===true&&result.data?.productId===input.id&&result.data.variantId===input.variantId)return {status:'AUTHORIZED',data:result};
   }
   return {status:status===401?'SESSION_REQUIRED':status===403?'DENIED':status===400?'INVALID_INPUT':'UNAVAILABLE'};
  }catch{return unavailable()}
 }});
}
