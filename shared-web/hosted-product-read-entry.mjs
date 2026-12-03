// Web lifecycle composition for the exact Core hosted launcher and Security owner.
// No listener, credentials discovery, fixture fallback, migration or permission issuer.
const projectId='bb6eb74e-5990-44d0-abb5-d65ed89e4154';
const environmentId='64f32196-52c6-4f42-a299-406e181adde8';
const productOps=new Set(['catalog.lookup','catalog.name','catalog.selection','product.read']);
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const fn=x=>typeof x==='function';
export async function startHostedProductReadWeb({config={},ports={},startCoreHostedProductReads,createHcHostedSessionOwner,signals=process}={}){
 if(config.enabled===undefined||config.enabled===false)return null;
 const {environment,deployment,origin,basePath,tenant,audience,releaseOperations,listenHost='::1',port}=config;
 let url;try{url=new URL(origin)}catch{throw TypeError('Reviewed private HTTPS origin required')}
 if(config.enabled!==true||environment!=='test'||deployment?.projectId!==projectId||deployment?.environmentId!==environmentId||url.protocol!=='https:'||url.origin!==origin||!['','/HobbyCorner'].includes(basePath)||!atom(tenant)||!atom(audience)||!Array.isArray(releaseOperations)||!releaseOperations.includes('product.read')||releaseOperations.some(op=>!productOps.has(op))||new Set(releaseOperations).size!==releaseOperations.length||!['::1','127.0.0.1','::'].includes(listenHost)||!Number.isInteger(port)||port<1||port>65535||![startCoreHostedProductReads,createHcHostedSessionOwner,ports.admitHost,ports.verifyCommissioning,ports.openSessionDependencies,ports.buildProtectedReads,ports.admitTool,ports.renderTool,signals?.once,signals?.removeListener].every(fn))throw TypeError('Reviewed private product-only composition required');
 if(ports.createTransportServer!==undefined&&!fn(ports.createTransportServer))throw TypeError('Reviewed owner transport factory required');
 const target=Object.freeze({projectId,environmentId}),ops=Object.freeze([...releaseOperations]);
 let runtime=null,stopRequested=false,closePromise;
 const unhook=()=>{signals.removeListener('SIGINT',stop);signals.removeListener('SIGTERM',stop)};
 const close=()=>{stopRequested=true;if(!runtime)return Promise.resolve();return closePromise??=Promise.resolve().then(()=>runtime.close()).finally(unhook)};
 const stop=()=>{stopRequested=true;void close().catch(()=>{signals.exitCode=1})};
 signals.once('SIGINT',stop);signals.once('SIGTERM',stop);
 try{
  runtime=await startCoreHostedProductReads({enabled:true,environment,deployment:target,origin,basePath,tenant,audience,releaseOperations:ops,listenHost,port,admitHost:ports.admitHost,verifyCommissioning:ports.verifyCommissioning,
   buildSession:async binding=>{
    const d=await ports.openSessionDependencies({deployment:target,origin,tenant,audience});
    if(!fn(d?.close))throw Error('Reviewed session dependencies unavailable');
    try{
     const owner=createHcHostedSessionOwner({enabled:true,environment,deployment:target,origin,verifyContext:binding.verifyContext,verifyHostAdmission:binding.verifyHostAdmission,admitLogin:d.admitLogin,identity:d.identity,store:d.store,continuousSession:d.continuousSession,readAdmittedProfiles:d.readAdmittedProfiles,close:d.close,...(d.now?{now:d.now}:{})});
     if(!owner?.session||!owner?.browserSession||!fn(owner.close))throw Error('Security owner unavailable');
     return owner;
    }catch(e){await d.close();throw e}
   },buildProtectedReads:ports.buildProtectedReads,admitTool:ports.admitTool,renderTool:ports.renderTool,...(ports.presentation===undefined?{}:{presentation:ports.presentation}),...(ports.createTransportServer===undefined?{}:{createTransportServer:ports.createTransportServer})});
  if(!runtime||!fn(runtime.close))throw Error('Core runtime unavailable');
  if(stopRequested){await close();return null}
  return Object.freeze({address:runtime.address,operations:ops,close});
 }catch(e){try{if(runtime&&fn(runtime.close))await close()}finally{unhook()}throw e}
}
