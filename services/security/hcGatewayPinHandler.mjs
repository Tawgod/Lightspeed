// Mount the exact shared PIN and page-scoped Employee Home re-verification routes.
// No listener, identity/session issuer, proxy or fallback. The receiver verifies
// the authenticated gateway envelope and rechecks independently enrolled devices.
const routes=Object.freeze({'/HobbyCorner/private/session/login':'POST','/HobbyCorner/private/session':'GET','/HobbyCorner/private/session/logout':'POST','/HobbyCorner/private/employee/personal/unlock':'POST','/HobbyCorner/private/employee/personal/session':'GET','/HobbyCorner/private/employee/personal/logout':'POST'});
const personalBase='/HobbyCorner/private/employee/personal/';
const reply=(res,status,code)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({status:code}))};
function single(req,name){const values=[];for(let i=0;i<req.rawHeaders.length;i+=2)if(req.rawHeaders[i].toLowerCase()===name)values.push(req.rawHeaders[i+1]);if(values.length>1)throw Error('Duplicate header');return values[0]??'';}
export function createHcGatewayPinHandler({admission,handleSession}={}){
 if(!['bind','admitHost','release'].every(k=>typeof admission?.[k]==='function')||typeof handleSession!=='function')throw TypeError('Existing admitted PIN session handler required');
 return async(req,res)=>{
  if(!Object.hasOwn(routes,req.url))return false; // preserve existing public routing
  if(req.method!==routes[req.url]){reply(res,405,'METHOD_NOT_ALLOWED');return true;}
  let bound;
  try{
   const proof=single(req,'x-hc-gateway-proof'),signature=single(req,'x-hc-gateway-signature'),cookie=single(req,'cookie'),length=single(req,'content-length');
   if(!proof||proof.length>2048||!signature||signature.length!==64||cookie.length>256||single(req,'transfer-encoding')||single(req,'content-encoding')||single(req,'authorization')){reply(res,403,'DENIED');return true;}
   const unlock=req.url===personalBase+'unlock',personalLogout=req.url===personalBase+'logout',jsonBody=req.url.endsWith('/login')||unlock||personalLogout;
   const maximum=unlock?1024:512;
   if(jsonBody?single(req,'content-type')!=='application/json'||!/^(0|[1-9][0-9]{0,3})$/.test(length)||+length>maximum: length!==''&&length!=='0'){reply(res,400,'INVALID_INPUT');return true;}
   const chunks=[];let n=0;for await(const chunk of req){n+=chunk.length;if(n>maximum||n>+(length||0)){reply(res,400,'INVALID_INPUT');return true;}chunks.push(chunk);}
   if(n!==+(length||0)){reply(res,400,'INVALID_INPUT');return true;}
   const body=Buffer.concat(chunks),raw=body.toString('utf8');
   if(req.url.endsWith('/login')||unlock){let parsed;try{parsed=JSON.parse(raw)}catch{reply(res,400,'INVALID_INPUT');return true;}if(!parsed||Object.getPrototypeOf(parsed)!==Object.prototype||Object.keys(parsed).length!==1||typeof parsed.pin!=='string'||!/^[0-9]{4}$/.test(parsed.pin)||JSON.stringify(parsed)!==raw){reply(res,400,'INVALID_INPUT');return true;}}
   if(personalLogout&&raw!=='{}'){reply(res,400,'INVALID_INPUT');return true;}
   bound=await admission.bind({method:req.method,path:req.url,body,cookie,proof,signature});
   if(!bound){reply(res,403,'DENIED');return true;}
   await handleSession(bound,res);return true;
  }catch{if(!res.headersSent)reply(res,503,'UNAVAILABLE');else res.destroy();return true;}
  finally{if(bound)admission.release(bound);}
 };
}
