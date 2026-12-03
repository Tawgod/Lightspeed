// R1 Core private routing only. The Security owner implements all browser session
// handling; the Timeclock owner implements PIN identity. No listener or secret discovery.
const tools=Object.freeze({'product-manager':'products','inventory-counting':'count','product-scanner':'scanner'});
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const send=(res,status,code)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({error:{code}}))};
export function createAlphaPrivateBindings({origin,basePath='',tenant,audience,admitHost}={}){
 const u=new URL(origin);if(u.protocol!=='https:'||u.origin!==origin||!atom(tenant)||!atom(audience)||typeof admitHost!=='function'||!['','/HobbyCorner'].includes(basePath))throw TypeError('Explicit private HTTPS host and admitted context required');
 const states=new WeakMap();
 const current=async req=>{
  if(req.headers.host!==u.host||req.headers.origin!==undefined&&req.headers.origin!==origin||![undefined,'same-origin','none'].includes(req.headers['sec-fetch-site']))return null;
  const a=await admitHost(req);return a&&['site','device','generation'].every(k=>atom(a[k]))?Object.freeze({tenant,environment:'test',site:a.site,device:a.device,audience,generation:a.generation}):null;
 };
 const verifyContext=async req=>{const prior=states.get(req)?.context,now=await current(req);return prior&&now&&Object.keys(prior).every(k=>prior[k]===now[k])?prior:null;};
 async function bind(req){
  const context=await current(req);if(!context)return null;
  const path=req.url;if(typeof path!=='string'||path.length>2048||!path.startsWith(basePath+'/')||/[\\#\u0000-\u001f\u007f]/.test(path)||/%2f|%5c|%2e/i.test(path.split('?')[0]))return null;
  const relative=path.slice(basePath.length),m=/^\/tools\/([a-z-]+)(\/api\/hc\/v1\/[^#]*|\/)$/u.exec(relative);
  const tool=m&&Object.hasOwn(tools,m[1])?tools[m[1]]:null;
  if(relative.split('?')[0].split('/').some(x=>x==='.'||x==='..'))return null;
  const state={context,relative,tool,api:tool&&m[2].startsWith('/api/')?m[2]:null};states.set(req,state);return state;
 }
 return Object.freeze({origin,verifyContext,verifyHostAdmission:async req=>!!await verifyContext(req),resolveTool:req=>states.get(req)?.tool??null,bind,release:req=>states.delete(req)});
}
// Static-only Web presentation: literal reviewed routes, no filesystem paths,
// query strings, data or API fallback. The renderer receives no request or lease.
function preparePresentation(presentation){
 if(presentation===undefined)return null;
 if(!Array.isArray(presentation?.paths)||!presentation.paths.length||presentation.paths.length>100||typeof presentation.render!=='function')throw TypeError('Reviewed static presentation required');
 const routes=new Map();
 for(const path of presentation.paths){
  let tool=null,type;
  if(path==='/')type='text/html; charset=utf-8';
  else if(path==='/login.js')type='text/javascript; charset=utf-8';
  else if(path==='/private.css')type='text/css; charset=utf-8';
  else {
   const m=typeof path==='string'&&/^\/tools\/([a-z-]+)\/(mount\.js|assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:m?js|css))$/.exec(path);
   if(!m||!Object.hasOwn(tools,m[1]))throw TypeError('Invalid static presentation path');
   tool=tools[m[1]];type=path.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8';
  }
  if(routes.has(path))throw TypeError('Duplicate static presentation path');
  routes.set(path,Object.freeze({path,tool,type}));
 }
 return {routes,render:presentation.render};
}
export function createAlphaPrivateHost({enabled=false,environment='test',bindings,session,browserSession,protectedRead,admitTool,renderTool,presentation}={}){
 if(environment!=='test'||typeof enabled!=='boolean')throw TypeError('Isolated test host only');
 if(!enabled)return async(_req,res)=>send(res,503,'UNAVAILABLE');
 if(!bindings||!['bind','release','verifyHostAdmission','resolveTool'].every(k=>typeof bindings[k]==='function')||typeof session?.beginRequest!=='function'||!['login','status','logout','listProfiles','readSessionToken'].every(k=>typeof browserSession?.[k]==='function')||typeof protectedRead!=='function'||typeof admitTool!=='function'||typeof renderTool!=='function')throw TypeError('Existing Security browser session, protected read and reviewed Web mount required');
 const staticWeb=preparePresentation(presentation);
 const sessionRoutes=Object.freeze({'/private/session/roster':'listProfiles','/private/session':'status','/private/session/login':'login','/private/session/logout':'logout'});
 return async(req,res)=>{
  const original=req.url;
  try{
   const state=await bindings.bind(req);if(!state)return send(res,403,'HOST_DENIED');
   if(Object.hasOwn(sessionRoutes,state.relative))return await browserSession[sessionRoutes[state.relative]](req,res);
   const page=staticWeb?.routes.get(state.relative);
   if(page){
    if(req.method!=='GET')return send(res,405,'METHOD_NOT_ALLOWED');
    let lease=null;
    if(page.tool){
     const token=await browserSession.readSessionToken(req);if(!token)return send(res,401,'SESSION_REQUIRED');
     lease=await session.beginRequest(req,token);if(lease.status!=='AUTHENTICATED')return send(res,lease.status==='UNAVAILABLE'?503:401,'SESSION_REQUIRED');
     if(await admitTool({tool:page.tool,lease})!==true)return send(res,403,'FORBIDDEN');
    }
    const current=async()=> (!lease||await lease.checkCurrent()==='CURRENT')&&await bindings.verifyHostAdmission(req);
    if(!await current())return send(res,503,'UNAVAILABLE');
    const body=await staticWeb.render(Object.freeze({path:page.path,tool:page.tool}));
    if(typeof body!=='string'||Buffer.byteLength(body)>2*1024*1024||!await current())return send(res,503,'UNAVAILABLE');
    res.writeHead(200,{'Content-Type':page.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(body);return;
   }
   if(!state.tool)return send(res,404,'NOT_FOUND');
   if(req.method!=='GET')return send(res,405,'METHOD_NOT_ALLOWED');
   const token=await browserSession.readSessionToken(req);if(!token)return send(res,401,'SESSION_REQUIRED');
   if(state.api){req.url=state.api;return await protectedRead(req,res);}
   const lease=await session.beginRequest(req,token);if(lease.status!=='AUTHENTICATED')return send(res,lease.status==='UNAVAILABLE'?503:401,'SESSION_REQUIRED');
   if(await admitTool({tool:state.tool,lease})!==true)return send(res,403,'FORBIDDEN');
   if(await lease.checkCurrent()!=='CURRENT'||!await bindings.verifyHostAdmission(req))return send(res,503,'UNAVAILABLE');
   return await renderTool({req,res,tool:state.tool});
  }catch{if(!res.headersSent)return send(res,503,'UNAVAILABLE');res.destroy?.();}
  finally{req.url=original;bindings.release(req);}
 };
}
export async function startCorePrivateDevelopment({enabled=false,environment='test',startSessionFixture,startIdentityFixture,createBrowserSession,assignedPolicies,admitLogin,buildProtectedRead,admitTool,renderTool,bindings,now}={}){
 if(enabled!==true||environment!=='test')return null;
 if(!bindings||[startSessionFixture,startIdentityFixture,createBrowserSession,buildProtectedRead,admitLogin].some(f=>typeof f!=='function'))throw TypeError('Exact owner fixture and host dependencies required');
 const fixture=await startSessionFixture({enabled:true,environment:'test',startIdentityFixture,assignedPolicies,verifyContext:bindings.verifyContext,admitLogin,...(now?{now}:{})});
 if(!fixture)throw Error('Fixture unavailable');
 try{
  const browserSession=createBrowserSession({enabled:true,environment:'test',privateOrigin:bindings.origin,verifyHostAdmission:bindings.verifyHostAdmission,session:fixture.session,profiles:fixture.profiles});
  const protectedRead=await buildProtectedRead({session:fixture.session,resolveTool:bindings.resolveTool,readSessionToken:browserSession.readSessionToken});
  const handler=createAlphaPrivateHost({enabled:true,bindings,session:fixture.session,browserSession,protectedRead,admitTool,renderTool});
  return Object.freeze({handler,close:fixture.close,fixturePin:fixture.fixturePin,metrics:fixture.metrics,withdrawEmployee:fixture.withdrawEmployee});
 }catch(e){await fixture.close();throw e;}
}
