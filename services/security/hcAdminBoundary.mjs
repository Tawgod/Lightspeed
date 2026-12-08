// Exact HTTP-shaped owner-side boundary. Not a mounted gateway or service.
// admit() must establish authenticated transport/current device/session or
// exact unadmitted enrollment ingress; context is opaque and never JSON.
const base='/HobbyCorner/private/security/';
const origin='https://timcorp-projects.com';
const routes=Object.freeze({
 'device/request':['POST','enrollment','requestDevice'],
 'device/status':['GET','enrollment','requestStatus'],
 'devices':['GET','admin','list'],
 'device/preview':['POST','admin','preview'],
 'device/confirm':['POST','admin','confirm'],
 'device/change-status':['POST','admin','changeStatus'],
 'roles':['GET','admin','roleList'],
 'role/options':['GET','admin','roleOptions'],
 'role/preview':['POST','admin','rolePreview'],
 'role/confirm':['POST','admin','roleConfirm'],
 'role/change-status':['POST','admin','roleStatus']
});
const statuses={OK:200,PENDING:200,APPROVED:200,PREVIEW:200,COMMITTED:200,VERIFIED_RECEIPT:200,DENIED:403,NOT_FOUND:404,INVALID:400,STALE:409,EXPIRED:410,LAST_STORE_DEVICE:409,UNAVAILABLE:503,UNKNOWN:503};
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&Buffer.from(x,'base64url').length===32&&Buffer.from(x,'base64url').toString('base64url')===x;
export const hcAdminPaths=Object.freeze(Object.keys(routes).map(x=>base+x));
export function createHcAdminBoundary({enabled=false,deviceAdmin,roleMetadata,rolePublisher,admit}={}){
 if(enabled!==true)return null;
 if(typeof admit!=='function'||!deviceAdmin||!roleMetadata||!rolePublisher)throw Error('REVIEWED_ADMIN_BOUNDARY_REQUIRED');
 const api={...deviceAdmin,roleList:roleMetadata.list,roleOptions:roleMetadata.options,rolePreview:roleMetadata.preview,roleConfirm:rolePublisher.confirm,roleStatus:rolePublisher.changeStatus};
 if(Object.values(routes).some(x=>typeof api[x[2]]!=='function'))throw Error('MISSING_ADMIN_PORT');
 const reply=(status,body,cookie='')=>({status,body:JSON.stringify(body),cookie,headers:{'Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'}});
 async function handle(req){
  try{
   if(!req||typeof req.path!=='string'||!req.path.startsWith(base))return null;
   const route=routes[req.path.slice(base.length)];if(!Object.hasOwn(routes,req.path.slice(base.length)))return reply(404,{status:'NOT_FOUND'});
   if(req.method!==route[0])return reply(405,{status:'INVALID'});
   if((req.method==='POST'?req.origin!==origin:!['',origin].includes(req.origin))||req.fetchSite!=='same-origin'||req.action!=='1'||typeof req.body!=='string'||Buffer.byteLength(req.body)>32768)return reply(403,{status:'DENIED'});
   let input;
   if(req.method==='GET'){if(req.body!=='')return reply(400,{status:'INVALID'})}
   else{if(req.contentType!=='application/json')return reply(400,{status:'INVALID'});try{input=JSON.parse(req.body);if(!input||Object.getPrototypeOf(input)!==Object.prototype)throw Error()}catch{return reply(400,{status:'INVALID'})}}
   const context=await admit(req,{kind:route[1],operation:route[2]});if(!context)return reply(403,{status:'DENIED'});
   const result=await api[route[2]](context,input);
   if(!result||!Object.hasOwn(statuses,result.status))return reply(503,{status:'UNAVAILABLE'});
   let cookie='';
   if(route[2]==='requestDevice'&&result.status==='PENDING'){
    if(!token(result.deviceCookie))return reply(503,{status:'UNAVAILABLE'});
    cookie='__Secure-hc-device='+result.deviceCookie+'; Path=/HobbyCorner/; Secure; HttpOnly; SameSite=Strict; Max-Age=31622400';
    const {deviceCookie,...safe}=result;return reply(statuses[result.status],safe,cookie)
   }
   if(Object.hasOwn(result,'deviceCookie'))return reply(503,{status:'UNAVAILABLE'});
   const body=JSON.stringify(result);if(Buffer.byteLength(body)>262144)return reply(503,{status:'UNAVAILABLE'});
   return reply(statuses[result.status],result)
  }catch{return reply(503,{status:'UNAVAILABLE'})}
 }
 return Object.freeze({handle})
}
