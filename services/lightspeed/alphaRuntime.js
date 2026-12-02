// Isolated, disabled-by-default Core Alpha runtime boundary. No listener, login
// route, deployment, provider credentials, process.env discovery or legacy mount.
import {createAlphaProtectedReadHandler} from './alphaReadComposition.js';
import {createAlphaReleaseScope} from './alphaReleaseScope.mjs';
import {ALPHA_READ_ROUTES} from '../../routes/alphaSharedReads.js';
const base='/api/hc/v1';
const permitted=[/^\/catalog\/(?:lookup|search|selection)$/,/^\/products\/[A-Za-z0-9_-]{1,100}$/,/^\/inventory\/products\/[A-Za-z0-9_-]{1,100}$/];
const reply=(res,status,code)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(JSON.stringify({version:'hc.alpha.read/1',readOnly:true,error:{code}}))};
export function createAlphaRuntime({enabled=false,environment='test',protectedReads,releaseOperations}={}){
 if(environment!=='test'||typeof enabled!=='boolean')throw TypeError('Isolated test runtime only');
 if(!enabled)return async(_req,res)=>reply(res,503,'READ_UNAVAILABLE');
 const release=releaseOperations===undefined?null:createAlphaReleaseScope({operations:releaseOperations,routes:ALPHA_READ_ROUTES,protectedReads});
 if(!release&&(!protectedReads||typeof protectedReads.classifyActivity!=='function'||!protectedReads.catalogProofIndex||!protectedReads.requestInventory||protectedReads.authority!==undefined||protectedReads.enabled!==undefined||protectedReads.environment!==undefined))throw TypeError('Explicit continuous Security and owner evidence dependencies required');
 if(release&&(protectedReads.enabled!==undefined||protectedReads.environment!==undefined))throw TypeError('Runtime owns enablement');
 const handler=createAlphaProtectedReadHandler({...protectedReads,enabled:true,environment});
 return async(req,res)=>{
  if(req.method!=='GET')return reply(res,405,'METHOD_NOT_ALLOWED');
  const path=typeof req.url==='string'?req.url.split('?')[0]:'';
  if(release?!release.permits(req.url):!path.startsWith(base)||!permitted.some(p=>p.test(path.slice(base.length))))return reply(res,404,'NOT_FOUND');
  return handler(req,res);
 };
}
