// Launch-mode direct, literal tool ingress. Existing shared domain consumer
// retains the actual session, permission, operation and field checks.
// No browser-selected service origin, generic proxy, credential or fallback.
const prefix='/HobbyCorner/tools/product-manager/api/hc/v1/products/';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
export function classifyLaunchToolRead(path,query,method){
 if(method!=='GET'||typeof path!=='string'||!path.startsWith(prefix)||typeof query!=='string'||!/^\?variantId=[A-Za-z0-9_-]{0,100}$/.test(query))return null;
 const product=path.slice(prefix.length),variant=query.slice('?variantId='.length)||null;
 if(!id(product)||variant!==null&&!id(variant))return null;
 return {routeId:'pm-first-product-read',input:{id:product,variantId:variant}};
}
const reply=(status,code)=>({status,body:JSON.stringify({status:code})});
export function createLaunchToolRead({scope,domainConsumer,now=Date.now}={}){
 if(!scope||typeof now!=='function'||domainConsumer!==undefined&&typeof domainConsumer?.execute!=='function')throw Error('LAUNCH_TOOL_SCOPE_REQUIRED');
 return async x=>{
  if(!exact(x,['method','path','query','token'])||typeof x.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(x.token))return reply(401,'SESSION_REQUIRED');
  const route=classifyLaunchToolRead(x.path,x.query,x.method);if(!route)return reply(403,'DENIED');
  if(!domainConsumer)return reply(503,'UNAVAILABLE');
  try{const r=await domainConsumer.execute({...route,scope:structuredClone(scope),deadline:now()+6500,token:x.token});
   if(r?.status!=='AUTHORIZED')return r?.status==='NOT_VERIFIED'||r?.status==='SESSION_REQUIRED'?reply(401,'SESSION_REQUIRED'):r?.status==='DENIED'?reply(403,'DENIED'):reply(503,'UNAVAILABLE');
   const b=r.data;if(b?.version!=='hc.alpha.read/1'||b.readOnly!==true||b.data?.productId!==route.input.id||b.data.variantId!==route.input.variantId)return reply(503,'UNAVAILABLE');
   const body=JSON.stringify(b);if(Buffer.byteLength(body)>262144)return reply(503,'UNAVAILABLE');return {status:200,body};
  }catch{return reply(503,'UNAVAILABLE')}
 };
}
