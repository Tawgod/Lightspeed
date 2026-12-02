// Private fictional test-host boundary only. No listener, public mount, real identity,
// actual-data authority, policy evaluator, or production session implementation.
const cookieName='__Host-hc-dev-session';
const tokenOk=t=>typeof t==='string'&&/^[A-Za-z0-9_-]{43}$/.test(t);
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const fixtureId=x=>typeof x==='string'&&/^9100[1-5]$/.test(x);
const safeLabel=x=>typeof x==='string'&&x.length>0&&x.length<=150&&!/[\u0000-\u001f\u007f]/u.test(x);
const header=(req,name)=>{const v=req.headers?.[name];return typeof v==='string'?v:null;};
const token=req=>{const h=header(req,'cookie');if(!h||h.length>4096)return null;const values=h.split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'=')).map(x=>x.slice(cookieName.length+1));return values.length===1&&tokenOk(values[0])?values[0]:null;};
const cookie=t=>cookieName+'='+t+'; Path=/; Secure; HttpOnly; SameSite=Strict'+(t?'':'; Max-Age=0');
const reply=(res,status,body,setCookie)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(setCookie?{'Set-Cookie':setCookie}:{})});res.end(JSON.stringify(body));};
const safeSession=r=>r?.status==='AUTHENTICATED'&&fixtureId(r.employee?.id)&&r.employee.active===true&&Number.isSafeInteger(r.expiresAt)&&Number.isSafeInteger(r.idleUntil)&&r.idleUntil<=r.expiresAt&&Array.isArray(r.permissions?.tools)&&r.permissions.tools.every(safeLabel)?{employeeId:r.employee.id,expiresAt:r.expiresAt,idleUntil:r.idleUntil,tools:[...new Set(r.permissions.tools)]}:null;
async function readBody(req){
 const length=header(req,'content-length');if(header(req,'content-type')!=='application/json'||header(req,'transfer-encoding')!==null||!length||!/^\d{1,3}$/.test(length)||+length<2||+length>512)throw Error('INVALID_BODY');
 const chunks=[];let n=0;for await(const chunk of req){n+=chunk.length;if(n>512)throw Error('INVALID_BODY');chunks.push(chunk);}if(n!==+length)throw Error('INVALID_BODY');
 const raw=Buffer.concat(chunks).toString('utf8'),body=JSON.parse(raw);if(JSON.stringify(body)!==raw)throw Error('INVALID_BODY');return body;
}
export function createHcPrivateDevelopmentBrowserSession({enabled=false,environment,privateOrigin,verifyHostAdmission,session,profiles}={}){
 if(enabled!==true||environment!=='test')return null;
 let url;try{url=new URL(privateOrigin);}catch{throw TypeError('Dedicated private HTTPS origin required');}
 if(url.protocol!=='https:'||url.origin!==privateOrigin||url.username||url.password||typeof verifyHostAdmission!=='function'||!['login','verify','logout'].every(k=>typeof session?.[k]==='function')||!Array.isArray(profiles)||profiles.length!==5||new Set(profiles.map(p=>p.employeeId)).size!==5||!profiles.every(p=>exact(p,['employeeId','label','active','hasPin'])&&fixtureId(p.employeeId)&&safeLabel(p.label)&&typeof p.active==='boolean'&&typeof p.hasPin==='boolean'))throw TypeError('Explicit private fictional host required');
 const roster=profiles.filter(p=>p.active&&p.hasPin).map(p=>({employeeId:p.employeeId,label:p.label}));
 const admit=async req=>{try{return header(req,'host')===url.host&&[null,'same-origin','none'].includes(header(req,'sec-fetch-site'))&&(!header(req,'origin')||header(req,'origin')===privateOrigin)&&await verifyHostAdmission(req)===true;}catch{return false;}};
 const allowed=async(req,res,method)=>{if(req.method!==method){reply(res,405,{status:'METHOD_NOT_ALLOWED'});return false;}if(!await admit(req)||method==='POST'&&header(req,'origin')!==privateOrigin){reply(res,403,{status:'DENIED'});return false;}return true;};
 // R1 read-only Core port; any future write route needs its own verified CSRF and effect admission.
 const readSessionToken=async req=>['GET','HEAD'].includes(req.method)&&await admit(req)?token(req):null;
 async function login(req,res){
  if(!await allowed(req,res,'POST'))return;
  let input;try{input=await readBody(req);}catch{return reply(res,400,{status:'INVALID_INPUT'});}
  if(!exact(input,['employeeId','pin'])||!fixtureId(input.employeeId)||typeof input.pin!=='string'||!/^\d{4}$/.test(input.pin))return reply(res,400,{status:'INVALID_INPUT'});
  try{
   const previous=token(req);if(previous){const existing=await session.verify(req,previous);if(existing?.status==='AUTHENTICATED')return reply(res,409,{status:'ALREADY_SIGNED_IN'});if(existing?.status==='UNAVAILABLE')return reply(res,503,{status:'UNAVAILABLE'});}
   if(!await admit(req))return reply(res,403,{status:'DENIED'});
   const r=await session.login(req,input),safe=safeSession(r);
   if(r?.status==='NOT_VERIFIED')return reply(res,401,{status:'NOT_VERIFIED'});
   if(!safe||!tokenOk(r.token)||!await admit(req)){if(tokenOk(r?.token))await session.logout(req,r.token).catch(()=>{});return reply(res,503,{status:'UNAVAILABLE'});}
   return reply(res,200,{status:'AUTHENTICATED',session:safe},cookie(r.token));
  }catch{return reply(res,503,{status:'UNAVAILABLE'});}
 }
 async function status(req,res){
  if(!await allowed(req,res,'GET'))return;
  try{const t=token(req);if(!t)return reply(res,401,{status:'SESSION_REQUIRED'});const r=await session.verify(req,t),safe=safeSession(r);if(r?.status==='NOT_VERIFIED')return reply(res,401,{status:'SESSION_REQUIRED'},cookie(''));if(!safe||!await admit(req))return reply(res,503,{status:'UNAVAILABLE'});return reply(res,200,{status:'AUTHENTICATED',session:safe});}catch{return reply(res,503,{status:'UNAVAILABLE'});}
 }
 async function logout(req,res){
  if(!await allowed(req,res,'POST'))return;
  try{const t=token(req);if(!t)return reply(res,200,{status:'LOGGED_OUT'},cookie(''));const r=await session.logout(req,t);if(!['LOGGED_OUT','NOT_VERIFIED'].includes(r?.status))return reply(res,503,{status:'UNAVAILABLE'},cookie(''));return reply(res,200,{status:'LOGGED_OUT'},cookie(''));}catch{return reply(res,503,{status:'UNAVAILABLE'},cookie(''));}
 }
 async function listProfiles(req,res){if(!await allowed(req,res,'GET'))return;return reply(res,200,{profiles:structuredClone(roster)});}
 return Object.freeze({login,status,logout,listProfiles,readSessionToken});
}
