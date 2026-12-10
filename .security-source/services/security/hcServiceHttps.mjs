// Fixed Railway HTTPS edge transport. Payloads remain JWE until owner dispatch.
import {Agent,request} from 'node:https';
const max=710000;
const pathOk=p=>typeof p==='string'&&/^\/internal\/hc\/[a-z0-9/-]+$/.test(p)&&!p.includes('//')&&!p.endsWith('/');
const failure=()=>Error('SERVICE_TRANSPORT_UNAVAILABLE');
const wireOk=w=>typeof w==='string'&&w.length<=max&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(w);
export function createHcServiceHttpsExchange({origin,path,timeoutMs=2000}={}){
 let u;try{u=new URL(origin)}catch{throw failure()}
 if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||!pathOk(path)||!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>8000)throw failure();
 const agent=new Agent({keepAlive:true,maxSockets:8,maxFreeSockets:2,rejectUnauthorized:true,minVersion:'TLSv1.2'});let closed=false;
 const exchange=wire=>new Promise((resolve,reject)=>{
  if(closed||!wireOk(wire))return reject(failure());let req,timer,done=false;
  function finish(err,value){if(done)return;done=true;clearTimeout(timer);if(err){req?.destroy();reject(failure())}else resolve(value)}
  try{req=request(new URL(path,u),{agent,method:'POST',headers:{'Content-Type':'application/jose','Content-Length':Buffer.byteLength(wire),'Accept':'application/jose','Accept-Encoding':'identity'}},res=>{
   if(res.statusCode!==200||res.headers['content-type']!=='application/jose'||res.headers['cache-control']!=='no-store'||res.headers['content-encoding']||res.headers['set-cookie'])return finish(failure());
   let size=0;const chunks=[];res.on('data',b=>{size+=b.length;if(size>max)return finish(failure());chunks.push(b)});res.on('error',()=>finish(failure()));res.on('aborted',()=>finish(failure()));res.on('end',()=>{const out=Buffer.concat(chunks).toString('ascii');finish(wireOk(out)?null:failure(),out)});
  });req.on('error',()=>finish(failure()));timer=setTimeout(()=>finish(failure()),timeoutMs);req.end(wire)}catch{finish(failure())}
 });
 return Object.freeze({exchange,close(){closed=true;agent.destroy()}});
}
// Mount before body parsers/logging. Match only one literal route; any other
// protected routes must remain denied by the owning server. No caller headers.
export function createHcServiceHttpsHandler({path,receiver}={}){
 if(!pathOk(path)||typeof receiver?.accept!=='function')throw failure();
 const deny=(res,status)=>{res.writeHead(status,{'Cache-Control':'no-store','Content-Type':'text/plain','X-Content-Type-Options':'nosniff'});res.end('Unavailable')};
 const one=(req,name)=>{const found=[];for(let i=0;i<req.rawHeaders.length;i+=2)if(req.rawHeaders[i].toLowerCase()===name)found.push(req.rawHeaders[i+1]);if(found.length>1)throw failure();return found[0]??''};
 return async(req,res)=>{
  if(req.url!==path)return false;
  try{
   if(req.method!=='POST'){deny(res,405);return true}
   const length=one(req,'content-length');if(one(req,'content-type')!=='application/jose'||one(req,'content-encoding')||one(req,'transfer-encoding')||one(req,'authorization')||one(req,'cookie')||!/^[1-9][0-9]{0,5}$/.test(length)||+length>max){deny(res,400);return true}
   const chunks=[];let size=0;for await(const b of req){size+=b.length;if(size>+length||size>max)throw failure();chunks.push(b)}
   if(size!==+length){deny(res,400);return true}
   const wire=Buffer.concat(chunks).toString('latin1');if(!wireOk(wire)){deny(res,403);return true}
   const result=await receiver.accept(wire);if(!wireOk(result)){deny(res,403);return true}
   res.writeHead(200,{'Content-Type':'application/jose','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Length':Buffer.byteLength(result)});res.end(result);return true;
  }catch{if(!res.headersSent)deny(res,503);else res.destroy();return true}
 };
}
