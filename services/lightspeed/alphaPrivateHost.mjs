// Private Alpha host adapter. Security owns identity, session and per-tool policy.
// Never mount in the public fixture portal or production; no listener or secret discovery.
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const COOKIE='__Host-hc-alpha';
const tools=Object.freeze({'product-manager':'products','inventory-counting':'count','product-scanner':'scanner'});
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const send=(res,status,body,extra={})=>{res.writeHead(status,{...headers,...extra});res.end(JSON.stringify(body))};
const error=(res,status,code)=>send(res,status,{error:{code}});
const cookie=(value,clear=false)=>`${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict${clear?'; Max-Age=0':''}`;
function token(req){const raw=req.headers.cookie;if(typeof raw!=='string'||raw.length>4096)return null;const found=raw.split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));if(found.length!==1)return null;const value=found[0].slice(COOKIE.length+1);return TOKEN.test(value)?value:null;}
async function body(req){if(req.headers['content-type']!=='application/json')throw Error('TYPE');let n=0;const parts=[];for await(const x of req){n+=x.length;if(n>512)throw Error('SIZE');parts.push(x)}return JSON.parse(Buffer.concat(parts).toString('utf8'));}
export function createAlphaPrivateBindings({origin,basePath='',tenant,audience,admitHost}={}){
 const u=new URL(origin);if(u.protocol!=='https:'||u.origin!==origin||!atom(tenant)||!atom(audience)||typeof admitHost!=='function'||!['','/HobbyCorner'].includes(basePath))throw TypeError('Explicit private HTTPS host and admitted context required');
 const states=new WeakMap();
 const verifyContext=req=>states.get(req)?.context??null;
 const resolveTool=req=>states.get(req)?.tool??null;
 const readSessionToken=req=>states.has(req)?token(req):null;
 async function bind(req){
  if(req.headers.host!==u.host||req.headers.origin!==undefined&&req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site')return null;
  const admitted=await admitHost(req);if(!admitted||!['site','device','generation'].every(k=>atom(admitted[k])))return null;
  const path=req.url;if(typeof path!=='string'||path.length>2048||!path.startsWith(basePath+'/')||/[\\#\u0000-\u001f\u007f]/.test(path)||/%2f|%5c|%2e/i.test(path.split('?')[0]))return null;
  const relative=path.slice(basePath.length),m=/^\/tools\/([a-z-]+)(\/api\/hc\/v1\/[^#]*|\/)$/u.exec(relative);
  const tool=m&&Object.hasOwn(tools,m[1])?tools[m[1]]:null;
  if(relative.split('?')[0].split('/').some(x=>x==='.'||x==='..'))return null;
  const state={context:Object.freeze({tenant,environment:'test',site:admitted.site,device:admitted.device,audience,generation:admitted.generation}),relative,tool,api:tool&&m[2].startsWith('/api/')?m[2]:null};
  states.set(req,state);return state;
 }
 return Object.freeze({origin,verifyContext,resolveTool,readSessionToken,bind,release:req=>states.delete(req)});
}
export function createAlphaPrivateHost({enabled=false,environment='test',bindings,session,profiles=[],protectedRead,admitTool,renderTool}={}){
 if(environment!=='test'||typeof enabled!=='boolean')throw TypeError('Isolated test host only');
 if(!enabled)return async(_req,res)=>error(res,503,'UNAVAILABLE');
 if(!bindings||!['bind','release','readSessionToken'].every(k=>typeof bindings[k]==='function')||!['login','verify','logout','beginRequest'].every(k=>typeof session?.[k]==='function')||typeof protectedRead!=='function'||typeof admitTool!=='function'||typeof renderTool!=='function'||!Array.isArray(profiles)||profiles.length>100||profiles.some(p=>!atom(p.employeeId)||typeof p.label!=='string'||p.label.length>100))throw TypeError('Existing Security, protected read and reviewed Web mount required');
 const roster=Object.freeze(profiles.map(p=>Object.freeze({employeeId:p.employeeId,label:p.label})));const ids=new Set(roster.map(p=>p.employeeId));if(ids.size!==roster.length)throw TypeError('Duplicate roster');
 return async(req,res)=>{
  const original=req.url;
  try{
   const state=await bindings.bind(req);if(!state)return error(res,403,'HOST_DENIED');
   const current=bindings.readSessionToken(req),path=state.relative;
   if(path==='/private/session/roster'&&req.method==='GET')return send(res,200,{profiles:roster});
   if(path==='/private/session'&&req.method==='GET'){
    const verified=await session.verify(req,current);if(verified.status!=='AUTHENTICATED')return error(res,verified.status==='UNAVAILABLE'?503:401,'SESSION_REQUIRED');
    return send(res,200,{status:'AUTHENTICATED',employeeId:verified.employee.id,expiresAt:verified.expiresAt,idleUntil:verified.idleUntil});
   }
   if(path==='/private/session/login'&&req.method==='POST'){
    if(req.headers.origin!==bindings.origin)return error(res,403,'ORIGIN_DENIED');
    let input;try{input=await body(req)}catch{return error(res,400,'INVALID_REQUEST')}
    if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==2||!ids.has(input.employeeId)||typeof input.pin!=='string'||!/^\d{4}$/.test(input.pin))return error(res,400,'INVALID_REQUEST');
    if(current){const old=await session.verify(req,current);if(old.status==='AUTHENTICATED')return error(res,409,'LOGOUT_REQUIRED');if(old.status==='UNAVAILABLE')return error(res,503,'UNAVAILABLE');}
    const result=await session.login(req,input);if(result.status!=='AUTHENTICATED'||!TOKEN.test(result.token??''))return error(res,result.status==='UNAVAILABLE'?503:401,'LOGIN_DENIED');
    return send(res,200,{status:'AUTHENTICATED',employeeId:result.employee.id,expiresAt:result.expiresAt,idleUntil:result.idleUntil},{'Set-Cookie':cookie(result.token)});
   }
   if(path==='/private/session/logout'&&req.method==='POST'){
    if(req.headers.origin!==bindings.origin)return error(res,403,'ORIGIN_DENIED');
    const result=await session.logout(req,current);if(result.status!=='LOGGED_OUT'&&result.status!=='NOT_VERIFIED')return error(res,503,'UNAVAILABLE');
    return send(res,200,{status:'LOGGED_OUT'},{'Set-Cookie':cookie('',true)});
   }
   if(!state.tool)return error(res,404,'NOT_FOUND');
   if(req.method!=='GET')return error(res,405,'METHOD_NOT_ALLOWED');
   if(!current)return error(res,401,'SESSION_REQUIRED');
   if(state.api){req.url=state.api;return await protectedRead(req,res);}
   const lease=await session.beginRequest(req,current);if(lease.status!=='AUTHENTICATED')return error(res,lease.status==='UNAVAILABLE'?503:401,'SESSION_REQUIRED');
   if(await admitTool({tool:state.tool,lease})!==true)return error(res,403,'FORBIDDEN');
   if(await lease.checkCurrent()!=='CURRENT')return error(res,503,'UNAVAILABLE');
   return await renderTool({req,res,tool:state.tool});
  }catch{if(!res.headersSent)return error(res,503,'UNAVAILABLE');res.destroy?.();}
  finally{req.url=original;bindings.release(req);}
 };
}
// Compose the actual encrypted Timeclock fixture and existing Security session, never actual credentials.
export async function startCorePrivateDevelopment({enabled=false,environment='test',startSessionFixture,startIdentityFixture,assignedPolicies,admitLogin,buildProtectedRead,admitTool,renderTool,bindings,now}={}){
 if(enabled!==true||environment!=='test')return null;
 if(!bindings||typeof startSessionFixture!=='function'||typeof startIdentityFixture!=='function'||typeof buildProtectedRead!=='function'||typeof admitLogin!=='function')throw TypeError('Explicit owner fixture and host dependencies required');
 const fixture=await startSessionFixture({enabled:true,environment:'test',startIdentityFixture,assignedPolicies,verifyContext:bindings.verifyContext,admitLogin,...(now?{now}:{})});
 if(!fixture)throw Error('Fixture unavailable');
 try{const protectedRead=await buildProtectedRead({session:fixture.session,resolveTool:bindings.resolveTool,readSessionToken:bindings.readSessionToken});
  const handler=createAlphaPrivateHost({enabled:true,bindings,session:fixture.session,profiles:fixture.profiles.map(p=>({employeeId:p.employeeId,label:p.label??p.employeeId})),protectedRead,admitTool,renderTool});
  return Object.freeze({handler,close:fixture.close,fixturePin:fixture.fixturePin,metrics:fixture.metrics,withdrawEmployee:fixture.withdrawEmployee});
 }catch(e){await fixture.close();throw e;}
}
