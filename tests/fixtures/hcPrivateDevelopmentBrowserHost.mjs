// Loopback-only test harness. Not the Shared Web portal or Core API, no deployment entrypoint.
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHcInstoreSession} from '../../services/security/hcInstoreSession.mjs';
import {selectHcToolPolicySnapshot} from '../../services/security/hcToolPolicySnapshot.mjs';
import {createHcPrivateDevelopmentBrowserSession} from './hcPrivateDevelopmentBrowserSession.mjs';
const profiles=['Ordinary fixture','Manager fixture','Restricted fixture','Inactive fixture','Unenrolled fixture'].map((label,i)=>({employeeId:String(91001+i),label,active:i!==3,hasPin:i!==4}));
const ctx={tenant:'hc-development-fixture',environment:'test',site:'fixture-store',device:'loopback-desk',audience:'hc-dev-fixture',generation:'g1'};
const policy=tools=>({revision:'p1',tools,operations:['catalog.product.read'],policy:{toolPolicies:Object.fromEntries(tools.map(t=>[t,{operations:['catalog.product.read'],policy:{fields:t==='products'?['name','retail']:['name']}}]))}});
const clone=structuredClone;
const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
export async function startPrivateBrowserTestHost(){
 let now=2000000,admitted=true,centralAvailable=true,adapter;const counters={pin:0,active:0,loads:0,provider:0,touches:0};const rows=new Map(),states=new Map(profiles.map(p=>[p.employeeId,{employeeId:p.employeeId,status:p.active?'ACTIVE':'INACTIVE',employmentGeneration:'e1',permissionRevision:'p1'}]));
 const admit=req=>admitted&&req.socket.remoteAddress==='127.0.0.1';
 const session=createHcInstoreSession({enabled:true,identity:{verifyPin:async(id,pin)=>{counters.pin++;const p=profiles.find(p=>p.employeeId===id);return p?.active&&p.hasPin&&pin==='1234'?{status:'VERIFIED',employee:{id,active:true,employeeNumber:null}}:{status:'NOT_VERIFIED'};},checkActive:()=>{counters.active++;throw Error('unexpected routine status');}},store:{insert:r=>{rows.set(r.key,clone(r));return true;},get:k=>clone(rows.get(k)??null),revoke:k=>{const r=rows.get(k);if(!r)return false;r.revoked=true;r.revision++;return true;},touch:(k,v,t,idle,last)=>{const r=rows.get(k);if(!r||r.revoked||r.revision!==v||t>=r.idleUntil||t>=r.expiresAt)return false;Object.assign(r,{revision:v+1,idleUntil:idle,lastActivityAt:last});counters.touches++;return true;}},verifyContext:req=>admit(req)?ctx:null,admitLogin:()=>true,now:()=>now,requestMaxMs:5000,continuousSession:{readState:({employeeId})=>centralAvailable?clone(states.get(employeeId)??null):null,loadPermissions:({employeeId})=>{counters.loads++;return policy(employeeId==='91003'?['scanner']:['products','scanner']);}}});
 const dir=mkdtempSync(join(tmpdir(),'hc-browser-fixture-'));let server;
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout','key.pem','-out','cert.pem'],{cwd:dir,stdio:'ignore',timeout:10000});
  const cert=readFileSync(join(dir,'cert.pem')),key=readFileSync(join(dir,'key.pem'));
  server=createServer({cert,key,requestTimeout:3000,headersTimeout:2000},async(req,res)=>{
   try{
    if(req.url==='/login')return await adapter.login(req,res);
    if(req.url==='/status')return await adapter.status(req,res);
    if(req.url==='/logout')return await adapter.logout(req,res);
    if(req.url==='/profiles')return await adapter.listProfiles(req,res);
    const tool={'/fixture/products':'products','/fixture/scanner':'scanner'}[req.url];
    if(tool&&req.method==='GET'){
     const lease=await session.beginRequest(req,await adapter.readSessionToken(req));if(lease.status!=='AUTHENTICATED')return send(res,lease.status==='UNAVAILABLE'?503:401,{status:lease.status});
     const selected=selectHcToolPolicySnapshot(lease.permissionSnapshot,tool);if(selected.status!=='SELECTED'||!selected.snapshot.operations.includes('catalog.product.read'))return send(res,403,{status:'DENIED'});
     if(await lease.checkCurrent()!=='CURRENT')return send(res,503,{status:'UNAVAILABLE'});counters.provider++;
     const data={name:'Fictional kit',...(selected.snapshot.policy.fields.includes('retail')?{retail:'5.00'}:{})};
     if(!await lease.completeActivity()||await lease.checkCurrent()!=='CURRENT')return send(res,503,{status:'UNAVAILABLE'});return send(res,200,{data});
    }
    if(req.url==='/'&&req.method==='GET'&&admit(req)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end('<!doctype html><title>Private fictional browser test</title><main>Private fictional browser test</main>');}
    return send(res,404,{status:'NOT_FOUND'});
   }catch{if(!res.headersSent)send(res,503,{status:'UNAVAILABLE'});else res.destroy();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin='https://127.0.0.1:'+server.address().port;
  adapter=createHcPrivateDevelopmentBrowserSession({enabled:true,environment:'test',privateOrigin:origin,verifyHostAdmission:admit,session,profiles});
  return {origin,cert,counters:()=>({...counters}),advance:n=>now+=n,admit:v=>admitted=v,available:v=>centralAvailable=v,withdraw:id=>{const s=states.get(id);states.set(id,{...s,status:'INACTIVE',employmentGeneration:'e2'});},close:async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});rmSync(dir,{recursive:true,force:true});}};
 }catch(e){server?.close();rmSync(dir,{recursive:true,force:true});throw e;}
}
// Browser runner starts only this isolated loopback fixture and terminates it after testing.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const h=await startPrivateBrowserTestHost();console.log(h.origin);process.once('SIGTERM',async()=>{await h.close();process.exit(0);});}
