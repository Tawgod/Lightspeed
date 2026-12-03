import {createServer} from 'node:http';
import {createOrdersServiceHandler} from './runtime.mjs';
// The only permitted initial target. Do not reuse the legacy server entrypoint.
const project='bb6eb74e-5990-44d0-abb5-d65ed89e4154';
const environment='64f32196-52c6-4f42-a299-406e181adde8';
let ports={},server;
try{
 const env=process.env,port=Number(env.PORT);
 if(env.RAILWAY_PROJECT_ID!==project||env.RAILWAY_ENVIRONMENT_ID!==environment||!/^\d{1,5}$/.test(env.PORT??'')||!Number.isInteger(port)||port<1||port>65535)throw Error('Target mismatch');
 if(!['true','false'].includes(env.HC_ORDERS_RUNTIME_ENABLED??''))throw Error('Explicit mode required');
 const enabled=env.HC_ORDERS_RUNTIME_ENABLED==='true';
 // No copied vendor/Bot/legacy authentication secrets may be present here.
 if(['LIGHTSPEED_TOKEN','DISCORD_TOKEN','SPECIAL_ORDERS_ADMIN_KEY','SCANNER_SESSION_SECRET','MS_GRAPH_CLIENT_SECRET','DATABASE_URL'].some(k=>Object.hasOwn(env,k)))throw Error('Legacy configuration forbidden');
 if(enabled){
  // This fixed, reviewed source file is intentionally absent until shared
  // transport and existing-table read admission are independently approved.
  const {createReviewedOrdersPorts}=await import('./private-ports.mjs');
  ports=await createReviewedOrdersPorts({environment:env,projectId:project,environmentId:environment});
  if(typeof ports?.verifyCommissioning!=='function'||await ports.verifyCommissioning()!==true||typeof ports?.admitListRead!=='function'||typeof ports?.close!=='function')throw Error('Commissioning unavailable');
 }
 const handler=createOrdersServiceHandler({enabled,verifyCommissioning:ports.verifyCommissioning,admitListRead:ports.admitListRead});
 // Enabled transport is supplied by Security, not a cleartext fallback.
 if(enabled&&typeof ports.createTransportServer!=='function')throw Error('Approved transport required');
 server=enabled?ports.createTransportServer(handler):createServer(handler);
 if(!server||server.listening!==false||typeof server.listen!=='function'||typeof server.close!=='function')throw Error('Invalid transport');
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'::',resolve)});
 let closing=false;const close=async()=>{if(closing)return;closing=true;await new Promise(resolve=>server.close(resolve));await ports.close?.();};
 for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>{void close().catch(()=>{process.exitCode=1})});
 console.log(enabled?'HC_ORDERS_COMMISSIONED':'HC_ORDERS_DISABLED');
}catch{
 try{if(server?.listening)await new Promise(resolve=>server.close(resolve));await ports.close?.();}catch{}
 console.error('HC_ORDERS_STARTUP_UNAVAILABLE');process.exitCode=1;
}
