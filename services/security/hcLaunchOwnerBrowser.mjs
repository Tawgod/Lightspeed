// Canonical Owner-only browser response adapter. A verified gateway envelope
// must provide the transport proof; no public direct handler is mounted here.
const base='/HobbyCorner/private/security/';
const origin='https://timcorp-projects.com';
const name='__Secure-hc-owner';
const routes=Object.freeze({'owner/session':'GET','owner/login':'POST','owner/logout':'POST','roles':'GET','role/options':'GET','role/preview':'POST','role/confirm':'POST','role/change-status':'POST'});
const tokenOk=t=>typeof t==='string'&&/^[A-Za-z0-9_-]{43}$/.test(t)&&Buffer.from(t,'base64url').toString('base64url')===t;
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const cookie=t=>name+'='+t+'; Path='+base+'; Secure; HttpOnly; SameSite=Strict'+(t?'':'; Max-Age=0');
const reply=(http,status,data={},setCookie='')=>({status:http,body:JSON.stringify({status,...data}),cookie:setCookie});
const statusCode=s=>({OK:200,PREVIEW:200,COMMITTED:200,VERIFIED_RECEIPT:200,INVALID:400,DENIED:403,STALE:409,NOT_FOUND:404,UNAVAILABLE:503,UNKNOWN:503})[s]??503;
export function createHcLaunchOwnerBrowser({control,verifyIngress}={}){
 if(typeof verifyIngress!=='function'||!['login','authorize','logout'].every(k=>typeof control?.owner?.[k]==='function')||typeof control?.roles!=='function')throw Error('OWNER_INGRESS_REQUIRED');
 return async function browser(context){
  try{
   if(await verifyIngress(context)!==true)return reply(403,'DENIED');
   const {method,path,query,body,cookie:rawCookie,requestOrigin,contentType}=context;
   if(typeof path!=='string'||!path.startsWith(base)||query!==''||typeof body!=='string'||Buffer.byteLength(body)>180000||typeof rawCookie!=='string')return reply(400,'INVALID');
   const route=path.slice(base.length);if(!Object.hasOwn(routes,route)||routes[route]!==method)return reply(404,'NOT_FOUND');
   const token=rawCookie===name+'='+rawCookie.slice(name.length+1)&&tokenOk(rawCookie.slice(name.length+1))?rawCookie.slice(name.length+1):'';
   if(rawCookie!==''&&!token)return reply(400,'INVALID');
   if(method==='POST'&&(requestOrigin!==origin||contentType!=='application/json'))return reply(403,'DENIED');
   if(method==='GET'&&body!=='')return reply(400,'INVALID');
   if(route==='owner/login'){
    if(Buffer.byteLength(body)>2048)return reply(400,'INVALID');
    let input;try{input=JSON.parse(body)}catch{return reply(400,'INVALID')}
    if(!exact(input,['password'])||typeof input.password!=='string')return reply(400,'INVALID');
    if(token&&await control.owner.authorize(token))return reply(409,'ALREADY_SIGNED_IN');
    const r=await control.owner.login(input.password);
    if(r.status==='RATE_LIMITED')return reply(429,r.status);
    if(r.status==='NOT_VERIFIED')return reply(401,r.status);
    if(r.status!=='AUTHENTICATED'||!tokenOk(r.token)||!Number.isSafeInteger(r.expiresAt))return reply(503,'UNAVAILABLE');
    if(await verifyIngress(context)!==true){await control.owner.logout(r.token);return reply(503,'UNAVAILABLE')}
    return reply(200,'AUTHENTICATED',{owner:'Owner',expiresAt:r.expiresAt},cookie(r.token));
   }
   if(route==='owner/logout'){
    if(body!=='{}')return reply(400,'INVALID');
    if(!token)return reply(200,'LOGGED_OUT',{},cookie(''));
    const r=await control.owner.logout(token);return ['LOGGED_OUT','NOT_VERIFIED'].includes(r.status)?reply(200,'LOGGED_OUT',{},cookie('')):reply(503,'UNAVAILABLE',{},cookie(''));
   }
   if(!token)return reply(401,'SESSION_REQUIRED');
   const a=await control.owner.authorize(token);if(!a||a.employeeId!=='Owner'||a.method!=='owner-password')return reply(401,'SESSION_REQUIRED',{},cookie(''));
   if(route==='owner/session')return reply(200,'AUTHENTICATED',{owner:'Owner',expiresAt:a.expiresAt});
   let input=null;if(method==='POST'){try{input=JSON.parse(body)}catch{return reply(400,'INVALID')}}
   const result=await control.roles(route,method,token,input);
   if(await verifyIngress(context)!==true)return reply(503,'UNAVAILABLE');
   if(!result||!Object.hasOwn(result,'status'))return reply(503,'UNAVAILABLE');
   return {status:statusCode(result.status),body:JSON.stringify(result),cookie:''};
  }catch{return reply(503,'UNAVAILABLE')}
 };
}
