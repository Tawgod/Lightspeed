// First private hosted product-read release. No fixture login, fallback,
// environment secret discovery, dynamic checkout, stock or writer route.
import {createServer} from 'node:http';
import {createAlphaPrivateBindings,createAlphaPrivateHost} from './alphaPrivateHost.mjs';
import {createAlphaRuntime} from './alphaRuntime.js';
const projectId='bb6eb74e-5990-44d0-abb5-d65ed89e4154';
const environmentId='64f32196-52c6-4f42-a299-406e181adde8';
const eligible=new Set(['catalog.lookup','catalog.name','catalog.selection','product.read','catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields']);
const reply=(res,status,code)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({status:code}))};
// This is a server-side integration port. A reviewed build must supply exact
// Security, Catalog, Timeclock and Web factories, with no fictional fallback.
// verifyCommissioning is the owner-provided current ingress/identity/source
// and deployment admission check, not a boolean from the browser or env flag.
export async function startCoreHostedProductReads({enabled=false,environment='test',deployment,origin,basePath,tenant,audience,admitHost,verifyCommissioning,buildSession,buildProtectedReads,admitTool,renderTool,presentation,createTransportServer=createServer,releaseOperations,listenHost='::1',port=0}={}){
 if(environment!=='test'||typeof enabled!=='boolean')throw TypeError('Private development only');
 if(!enabled)return null;
 if(deployment?.projectId!==projectId||deployment?.environmentId!==environmentId||!Array.isArray(releaseOperations)||!releaseOperations.length||releaseOperations.some(op=>!eligible.has(op))||new Set(releaseOperations).size!==releaseOperations.length||![admitHost,verifyCommissioning,buildSession,buildProtectedReads,admitTool,renderTool,createTransportServer].every(f=>typeof f==='function')||!['::1','127.0.0.1','::'].includes(listenHost)||!Number.isInteger(port)||port<0||port>65535)throw TypeError('Exact private release configuration required');
 const ops=Object.freeze([...releaseOperations]);
 const facts=Object.freeze({projectId,environmentId,origin,tenant,audience,listenHost,operations:ops});
 if(await verifyCommissioning(facts)!==true)throw Error('Private commissioning unavailable');
 const bindings=createAlphaPrivateBindings({origin,basePath,tenant,audience,admitHost:async req=>await verifyCommissioning(facts)===true?admitHost(req):null});
 let owner=null,server=null,ready=false,closed=false;
 const close=async()=>{if(closed)return;closed=true;ready=false;if(server?.listening)await new Promise(resolve=>server.close(resolve));if(owner?.close)await owner.close()};
 try{
  owner=await buildSession({verifyContext:bindings.verifyContext,verifyHostAdmission:bindings.verifyHostAdmission,origin,tenant,audience});
  if(!owner?.session||!owner?.browserSession||typeof owner.close!=='function')throw Error('Approved owner session unavailable');
  const protectedReads=await buildProtectedReads({session:owner.session,resolveTool:bindings.resolveTool,readSessionToken:owner.browserSession.readSessionToken,operations:ops});
  if(protectedReads.requireFinalAuthority!==true||typeof protectedReads.classifyActivity!=='function')throw Error('Current Security required');
  const protectedRead=createAlphaRuntime({enabled:true,environment:'test',releaseOperations:ops,protectedReads});
  const handler=createAlphaPrivateHost({enabled:true,environment:'test',bindings,session:owner.session,browserSession:owner.browserSession,protectedRead,admitTool,renderTool,presentation});
  if(await verifyCommissioning(facts)!==true)throw Error('Commissioning withdrawn');
  // The reviewed Security ingress may create the single TLS server. Core owns
  // listen/close and never starts a second cleartext listener. Default HTTP is
  // preserved for the existing isolated fixture path, not direct TLS admission.
  server=createTransportServer(async(req,res)=>{
   if(req.url==='/healthz'&&req.method==='GET'){let current=false;try{current=ready&&await verifyCommissioning(facts)===true}catch{}return reply(res,current?200:503,current?'ready':'unavailable');}
   if(!ready)return reply(res,503,'unavailable');
   return handler(req,res);
  });
  if(!server||typeof server.once!=='function'||typeof server.listen!=='function'||typeof server.close!=='function'||typeof server.address!=='function'||server.listening!==false)throw Error('Unstarted reviewed transport server required');
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,listenHost,resolve)});
  ready=true;
  return Object.freeze({address:server.address(),operations:ops,close});
 }catch(e){await close();throw e}
}
