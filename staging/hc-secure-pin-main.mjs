// Existing HC Secure service actual runtime. Default off preserves legacy
// read-only readiness; enabled mode requires actual verified private PG roles.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {checkRuntime} from './hc-secure-runtime-readiness.js';
import {createHcPinActualPgPorts} from '../services/security/hcPinActualPgPorts.mjs';
import {createHcSecurePinOwner} from '../services/security/hcSecurePinOwner.mjs';
const target={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const routes=new Set(['/internal/hc/pin/authority-envelope/v1','/internal/hc/pin/device-envelope/v1','/internal/hc/pin/orders-control-envelope/v1','/internal/hc/operations/browser-envelope/v1']);
export async function startHcSecurePin(environment=process.env,{createOperationalPorts}={}){
 const deployment={projectId:environment.RAILWAY_PROJECT_ID,environmentId:environment.RAILWAY_ENVIRONMENT_ID,serviceId:environment.RAILWAY_SERVICE_ID},port=Number(environment.PORT);
 if(!Object.keys(target).every(k=>target[k]===deployment[k])||!Number.isSafeInteger(port)||port<1||port>65535||![undefined,'false','true'].includes(environment.HC_PIN_SECURE_ENABLED))throw Error('SECURE_TARGET_UNAVAILABLE');
 let ports,owner;
 try{
  if(environment.HC_PIN_SECURE_ENABLED==='true'){
   ports=createHcPinActualPgPorts({environment,deployment});
   console.log('HC_PIN_PG_PORTS_CONFIGURED');
   owner=await createHcSecurePinOwner({environment,deployment,...ports,createOperationalPorts});
   if(!owner)throw Error('PIN_OWNER_UNAVAILABLE');
  }else await checkRuntime({environment});
 }catch(e){await ports?.close();throw Error('SECURE_STARTUP_UNAVAILABLE')}
 let inflight=0;
 const server=createServer({requestTimeout:8000,headersTimeout:5000,keepAliveTimeout:3000,maxHeaderSize:8192},async(req,res)=>{
  const reply=(status,body)=>{res.writeHead(status,{'Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body))};
  if(req.url==='/health'&&req.method==='GET')return reply(200,{ready:true,mode:owner?'pin-owner':'private-readiness'});
  if(!routes.has(req.url))return reply(404,{status:'NOT_FOUND'});
  if(!owner||inflight>=16)return reply(503,{status:'UNAVAILABLE'});
  inflight++;try{if(!await owner.handle(req,res))reply(404,{status:'NOT_FOUND'})}catch{if(!res.headersSent)reply(503,{status:'UNAVAILABLE'});else res.destroy()}finally{inflight--}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'0.0.0.0',resolve)});
 console.log(owner?'HC_SECURE_PIN_OWNER_HTTP_READY':'HC_SECURE_RUNTIME_READINESS_OK read_only=true restricted_runtime=true login_routes=false');
 let closing=false;
 const close=async()=>{if(closing)return;closing=true;server.close();await owner?.close();await ports?.close()};
 process.once('SIGTERM',close);process.once('SIGINT',close);
 return Object.freeze({server,close});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)startHcSecurePin().catch(()=>{console.error('HC_SECURE_PIN_STARTUP_BLOCKED');process.exitCode=1});
