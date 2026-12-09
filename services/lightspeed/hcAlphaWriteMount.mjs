// Canonical Core's typed Alpha write ingress, distinct from catalog read key.
// No browser access, generic vendor path, raw data response or startup vendor write.
import pg from 'pg';
import {timingSafeEqual} from 'node:crypto';
import {prepareAlphaLedger} from './hcAlphaLedger.mjs';
import {createAlphaLiveWrites,decodeAlphaWrite} from './hcAlphaLiveWrites.mjs';
const path='/internal/hc/core/alpha-write/v1';
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const key=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const match=(a,b)=>key(a)&&key(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const target=e=>e?.RAILWAY_PROJECT_ID==='f7e91de7-43f6-472e-b4ca-46b0623f8e0e'&&e.RAILWAY_ENVIRONMENT_ID==='c562fbb2-8431-4beb-834d-6938b3a2ad10'&&e.RAILWAY_SERVICE_ID==='ed2adc5f-686b-4cc7-98d8-15e50b4efe95';
export function createAlphaWriteMount({environment:e,now=Date.now,fetchImpl=globalThis.fetch,log=console.info,makePool=o=>new pg.Pool(o)}={}){
 let writer=null,pool=null,inflight=0;
 const enabled=()=>target(e)&&e.HC_CORE_ALPHA_WRITE_ENABLED==='true'&&key(e.HC_CORE_ALPHA_WRITE_TOKEN)&&!match(e.HC_CORE_ALPHA_WRITE_TOKEN,e.HC_CORE_ALPHA_READ_TOKEN)&&Number.isFinite(Date.parse(e.HC_CORE_ALPHA_WRITE_UNTIL))&&now()<Date.parse(e.HC_CORE_ALPHA_WRITE_UNTIL);
 async function initialize(){
  if(!enabled())return;
  try{
   const u=new URL(e.HC_CORE_ALPHA_LEDGER_DATABASE_URL);
   if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='postgres.railway.internal'||!u.username||!u.password||!u.pathname||u.pathname==='/')throw Error('LEDGER_TARGET');
   pool=makePool({connectionString:e.HC_CORE_ALPHA_LEDGER_DATABASE_URL,max:3,connectionTimeoutMillis:2500,idleTimeoutMillis:30000,statement_timeout:5000});
   // Explicit one-time migration flag; actual service reference and current
   // private target are checked. No legacy data, shared roles or tables changed.
   const install=e.HC_CORE_ALPHA_LEDGER_INIT==='true'&&e.HC_CORE_ALPHA_LEDGER_BACKUP==='47aadf7a-28e9-4182-94a8-fbbadbb51750';
   const ready=await prepareAlphaLedger({pool,install});
   log('HC_ALPHA_WRITER_LEDGER:'+ready);
   if(ready!=='READY')return;
   writer=createAlphaLiveWrites({pool,domain:e.LIGHTSPEED_DOMAIN,token:e.LIGHTSPEED_TOKEN,now,fetchImpl,isEnabled:enabled});
   log('HC_ALPHA_WRITER:READY');
  }catch{log('HC_ALPHA_WRITER:UNAVAILABLE');writer=null;await pool?.end().catch(()=>{});pool=null}
 }
 const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body))};
 async function handle(req,res,next){
  if(req.url!==path)return next();
  if(req.method!=='POST')return send(res,405,{status:'METHOD_NOT_ALLOWED'});
  const a=req.headers.authorization;
  if(typeof a!=='string'||!a.startsWith('Bearer ')||!match(a.slice(7),e?.HC_CORE_ALPHA_WRITE_TOKEN)||req.headers.cookie||req.headers.origin)return send(res,403,{status:'DENIED'});
  if(!writer||!enabled()||inflight>=4)return send(res,503,{status:'UNAVAILABLE'});
  const size=req.headers['content-length'];
  if(req.headers['content-type']!=='application/json'||req.headers['transfer-encoding']||req.headers['content-encoding']||!/^[1-9][0-9]{0,3}$/.test(size??'')||+size>4096)return send(res,400,{status:'INVALID_INPUT'});
  inflight++;try{
   let n=0;const chunks=[];for await(const b of req){n+=b.length;if(n>4096)throw Error();chunks.push(b)}
   if(n!==+size)return send(res,400,{status:'INVALID_INPUT'});
   let q;try{q=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return send(res,400,{status:'INVALID_INPUT'})}
   if(exact(q,['operation','input'])&&q.operation==='connection'&&exact(q.input,[]))return send(res,200,{status:'READY',profile:'hc-alpha-live-write/1'});
   if(exact(q,['operation','actor','tool','requestId'])&&q.operation==='status')return send(res,200,await writer.status(q));
   if(!decodeAlphaWrite(q))return send(res,400,{status:'INVALID_INPUT'});
   const r=await writer.execute(q);
   return send(res,200,r);
  }catch{return send(res,503,{status:'UNAVAILABLE'})}finally{inflight--}
 }
 return Object.freeze({handle,initialize,close:async()=>{writer=null;await pool?.end()}});
}
