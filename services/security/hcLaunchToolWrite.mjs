import {classifyAlphaWrite,decodeBrowserAlphaWrite,validAlphaWriteResult} from './hcAlphaWriteContract.mjs';
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const reply=(status,code)=>({status,body:JSON.stringify({status:code})});
export function createLaunchToolWrite({scope,execute,now=Date.now}={}){
 if(!scope||typeof now!=='function'||execute!==undefined&&typeof execute!=='function')throw Error('LAUNCH_TOOL_SCOPE_REQUIRED');
 return async x=>{
  if(!exact(x,['method','path','query','token','body'])||typeof x.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(x.token))return reply(401,'SESSION_REQUIRED');
  const route=classifyAlphaWrite(x.path,x.query);if(!route||route.method!==x.method)return reply(403,'DENIED');
  const input=decodeBrowserAlphaWrite(route,x.body);if(!input)return reply(400,'INVALID_INPUT');
  if(!execute)return reply(503,'UNAVAILABLE');
  try{
   const r=await execute({...input,scope:structuredClone(scope),deadline:now()+6900,token:x.token});
   if(r?.status!=='AUTHORIZED')return r?.status==='NOT_VERIFIED'||r?.status==='SESSION_REQUIRED'?reply(401,'SESSION_REQUIRED'):r?.status==='DENIED'?reply(403,'DENIED'):reply(503,'UNAVAILABLE');
   if(!validAlphaWriteResult(r.data,input.requestId))return reply(503,'UNAVAILABLE');
   return {status:200,body:JSON.stringify(r.data)};
  }catch{return reply(503,'UNAVAILABLE')}
 };
}
