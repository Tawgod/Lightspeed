// Literal Split routes for the released Security owner-local domain consumer.
// This is not a public listener, permission issuer, provider or transport.
// Core supplies its existing reviewed protected read composition; Security
// supplies a request-bound opaque domain session. Only independently released
// operations may register. Never serialize the session facade or credential.
const base='/HobbyCorner/tools/split-recall';
const api='/api/hc/v1';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const query=x=>typeof x==='string'&&x.trim().length>0&&x.length<=256&&!/[\u0000-\u001f\u007f]/u.test(x);
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const target=x=>exact(x,['id'])&&id(x.id);
const specs=Object.freeze({
 'customer.search':{parse:x=>exact(x,['q','limit'])&&query(x.q)&&x.limit===100?'/customers/search?q='+encodeURIComponent(x.q)+'&limit=100':null},
 'customer.read':{parse:x=>target(x)?'/customers/'+x.id:null},
 'customer.credit':{parse:x=>target(x)?'/customers/'+x.id+'/credit':null},
 'sale.search':{parse:x=>exact(x,['customerId','limit'])&&id(x.customerId)&&x.limit===100?'/sales/search?customerId='+x.customerId+'&limit=100':null},
 'sale.read':{parse:x=>target(x)?'/sales/'+x.id:null},
 'fulfillment.read':{parse:x=>target(x)?'/sales/'+x.id+'/fulfillments':null}
});
const routeId=op=>'split-'+op.replaceAll('.','-');
const unavailable=()=>({status:'UNAVAILABLE'});
const invalid=()=>({status:'INVALID_INPUT'});
// Transport must independently admit the exact GET request, current device,
// session, nonce and path BEFORE invoking its owner-local consumer. The browser
// never supplies a route ID, tool name, token, operation or domain handler.
export function decodeSplitReadRequest({method,path}={}){
 if(method!=='GET'||typeof path!=='string'||path.length>2048||!path.startsWith(base+api+'/')||/[#\\\u0000-\u0020\u007f]/u.test(path))return null;
 const suffix=path.slice((base+api).length);
 let m,op,input;
 if((m=/^\/customers\/search\?q=([^&]+)&limit=100$/u.exec(suffix))){
  try{input={q:decodeURIComponent(m[1]),limit:100};op='customer.search';}catch{return null;}
 }else if((m=/^\/sales\/search\?customerId=([A-Za-z0-9_-]{1,100})&limit=100$/u.exec(suffix))){op='sale.search';input={customerId:m[1],limit:100};}
 else if((m=/^\/customers\/([A-Za-z0-9_-]{1,100})\/credit$/u.exec(suffix))){op='customer.credit';input={id:m[1]};}
 else if((m=/^\/sales\/([A-Za-z0-9_-]{1,100})\/fulfillments$/u.exec(suffix))){op='fulfillment.read';input={id:m[1]};}
 else if((m=/^\/customers\/([A-Za-z0-9_-]{1,100})$/u.exec(suffix))&&m[1]!=='search'){op='customer.read';input={id:m[1]};}
 else if((m=/^\/sales\/([A-Za-z0-9_-]{1,100})$/u.exec(suffix))&&m[1]!=='search'){op='sale.read';input={id:m[1]};}
 else return null;
 try{if(specs[op].parse(input)!==suffix)return null;}catch{return null;}
 return Object.freeze({routeId:routeId(op),operation:op,input:Object.freeze(input)});
}
// buildCoreRead receives ONLY the request-local facade, exact bound tool
// resolver and opaque token reader needed by createAlphaProtectedReadHandler.
// Core's existing requestBound authority, source mapping, field projection,
// retrieval receipt and final disclosure fences remain mandatory owner ports.
export function createSplitCoreDomainRoutes({releasedOperations,buildCoreRead}={}){
 if(!Array.isArray(releasedOperations)||releasedOperations.length===0||new Set(releasedOperations).size!==releasedOperations.length||releasedOperations.some(op=>!Object.hasOwn(specs,op))||typeof buildCoreRead!=='function')throw TypeError('Exact released Core read operations and owner composition required.');
 return Object.freeze(releasedOperations.map(operation=>Object.freeze({id:routeId(operation),tool:'split',async run({session,request,token,resolveTool,input}={}){
  let suffix;
  try{suffix=specs[operation].parse(input);}catch{return invalid();}
  if(!suffix||operation==='customer.read'&&input.id==='search'||operation==='sale.read'&&input.id==='search')return invalid();
  if(typeof session?.beginRequest!=='function'||!request||!token||typeof resolveTool!=='function'||resolveTool(request)!=='split')return unavailable();
  const req=Object.freeze({method:'GET',url:api+suffix});
  const boundSession=Object.freeze({verify:async()=>unavailable(),beginRequest:(r,t)=>r===req&&t===token?session.beginRequest(request,t):Promise.resolve(unavailable())});
  try{
   const handler=await buildCoreRead(Object.freeze({operation,session:boundSession,resolveTool:r=>r===req?resolveTool(request):null,readSessionToken:async r=>r===req?token:null}));
   if(typeof handler!=='function')return unavailable();
   let http=null,body=null,finished=false;
   const res={writeHead(status){if(http!==null||!Number.isInteger(status))throw Error('Invalid Core response');http=status;return this;},end(value){if(finished||typeof value!=='string'||Buffer.byteLength(value,'utf8')>262144)throw Error('Invalid Core response');finished=true;body=JSON.parse(value);}};
   await handler(req,res);
   if(!finished||!body||body.version!=='hc.alpha.read/1'||body.readOnly!==true||![200,400,401,403,404,405,409,422,429,502,503].includes(http))return unavailable();
   if(http===200&&(Object.hasOwn(body,'error')||!Object.hasOwn(body,'data')||typeof body.revision!=='string'||typeof body.complete!=='boolean'||typeof body.observedAt!=='string'))return unavailable();
   if(http!==200&&!body.error)return unavailable();
   // HTTP transport must independently map this bounded Core envelope. No
   // successful permission snapshot or raw provider data is returned here.
   return {status:'CORE_RESPONSE',http,body};
  }catch{return unavailable();}
 }})));
}
