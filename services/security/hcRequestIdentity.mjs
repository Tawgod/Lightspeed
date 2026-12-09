// Request-local reuse only. Each independent session operation gets a fresh
// employment lookup. No PIN caching, cross-request cache or policy caching.
import {AsyncLocalStorage} from 'node:async_hooks';
export function createHcRequestIdentity(authorize){
 if(typeof authorize!=='function')throw TypeError('Employee authority required');
 const scope=new AsyncLocalStorage();
 return Object.freeze({
  run:fn=>scope.run(new Map(),fn),
  async authorize(id){
   const cache=scope.getStore();
   if(!cache)return authorize(id);
   if(!cache.has(id)){
    const pending=Promise.resolve().then(()=>authorize(id)).then(result=>{
     if(result?.id!==id||result.canLookup!==true||typeof result.employmentGeneration!=='string'||!/^tc1-[a-f0-9]{64}$/.test(result.employmentGeneration))cache.delete(id);
     return result;
    },err=>{cache.delete(id);throw err});
    cache.set(id,pending);
   }
   return structuredClone(await cache.get(id));
  }
 });
}
