import {createSharedPinReservation} from './sharedPinReservation.mjs';
// Mount on the existing service listener BEFORE global express.json(), CORS,
// legacy routers or body logging. The two Security callbacks are mandatory:
// preflight checks approved server transport before reading a body; admitRequest
// binds the exact raw request to current caller/device/address authority and
// consumes its replay proof. Neither callback is implemented here.
const route='/internal/hc/pin/reserve';
const reply=(res,status,code)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({status:code}))};
function single(req,name){const values=[];for(let i=0;i<req.rawHeaders.length;i+=2)if(req.rawHeaders[i].toLowerCase()===name)values.push(req.rawHeaders[i+1]);if(values.length>1)throw Error('Duplicate header');return values[0]??'';}
export function createSharedPinReservationHttpHandler({reserveLogin,preflight,admitRequest}={}){
 if(typeof preflight!=='function'||typeof admitRequest!=='function')throw TypeError('Approved reservation transport required');
 const handle=createSharedPinReservation({reserveLogin,admitRequest});
 return async(req,res)=>{
  if(req.url!==route)return false;
  if(req.method!=='POST'){reply(res,405,'METHOD_NOT_ALLOWED');return true}
  try{
   if(await preflight(req)!==true){reply(res,403,'DENIED');return true}
   // Exact canonical 14-byte body; no cookies, query, chunking, encoding,
   // browser address fields, alternate PIN types or duplicate JSON keys.
   if(single(req,'content-type')!=='application/json'||single(req,'content-length')!=='14'||single(req,'transfer-encoding')||single(req,'content-encoding')||single(req,'cookie')){reply(res,403,'DENIED');return true}
   const chunks=[];let n=0;
   for await(const chunk of req){n+=chunk.length;if(n>14){reply(res,403,'DENIED');return true}chunks.push(chunk)}
   if(n!==14){reply(res,403,'DENIED');return true}
   const rawBody=Buffer.concat(chunks),raw=rawBody.toString('ascii');
   const matched=/^\{"pin":"([0-9]{4})"\}$/.exec(raw);
   if(!matched||!rawBody.equals(Buffer.from(raw,'ascii'))){reply(res,403,'DENIED');return true}
   const result=await handle({method:req.method,path:req.url,request:{httpRequest:req,rawBody},body:{pin:matched[1]}});
   reply(res,result.status,result.body.status);return true;
  }catch{if(!res.headersSent)reply(res,503,'UNAVAILABLE');else res.destroy();return true}
 };
}
