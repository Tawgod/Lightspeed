// Test-only, process-local identity fixture. No public listener, production pool,
// permissions, employee provisioning, persistent secrets or real employee records.
// Security/Core own the session, evaluator and tool-specific permissions.
import {createHmac,randomBytes,randomInt,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startIdentityLoopback} from './identity-loopback.mjs';
const profiles=Object.freeze([
 {employeeId:'91001',label:'Ordinary test employee',active:true,hasPin:true},
 {employeeId:'91002',label:'Manager test employee',active:true,hasPin:true},
 {employeeId:'91003',label:'Restricted test employee',active:true,hasPin:true},
 {employeeId:'91004',label:'Inactive test employee',active:false,hasPin:true},
 {employeeId:'91005',label:'Test employee needing PIN',active:true,hasPin:false}
].map(Object.freeze));
export async function startDevelopmentPinFixture({enabled=false,environment,createIdentityClient,now=Date.now}={}){
 if(enabled!==true||environment!=='test')return null;
 if(typeof createIdentityClient!=='function'||typeof now!=='function')throw TypeError('Existing Security identity client required');
 const dir=mkdtempSync(join(tmpdir(),'hc-dev-pin-'));
 const credentials=new Map(),hashes=new Map(),limits=new Map(),counts={pinReads:0,statusReads:0,limiterWrites:0};
 const secret=()=>randomBytes(32).toString('hex');
 const pepper=secret(),credential=secret(),throttle=secret(),audience='hc-dev-fixture';
 const pinHash=pin=>createHmac('sha256',pepper).update(pin).digest('hex');
 for(const p of profiles){if(!p.hasPin)continue;let pin;do{pin=String(randomInt(10000)).padStart(4,'0');}while([...credentials.values()].includes(pin));credentials.set(p.employeeId,pin);hashes.set(p.employeeId,pinHash(pin));}
 let listener,closed=false;
 const pool={async query({text,values}){
  if(closed)throw Error('Fixture closed');
  if(text.startsWith('INSERT INTO hc_security_identity.limits')){
   if(!Array.isArray(values)||values.length!==2||!/^[a-f0-9]{64}$/.test(values[0])||![5,120].includes(values[1]))throw Error('Unexpected limiter query');
   counts.limiterWrites++;
   const [scope,limit]=values,t=now();if(!Number.isSafeInteger(t)||t<0)throw Error('Fixture clock');
   const prior=limits.get(scope);const next=!prior||t-prior.start>=900000?{count:1,start:t}:{count:Math.min(prior.count+1,limit+1),start:prior.start};limits.set(scope,next);
   return {rowCount:1,rows:[{admitted:next.count<=limit}]};
  }
  const base='SELECT id::text AS id,active FROM employees WHERE id=$1::bigint';
  const pin=text===base+' AND active IS TRUE AND pin_hash=$2';
  if((!pin&&text!==base)||!Array.isArray(values)||values.length!==(pin?2:1))throw Error('Unexpected identity query');
  if(pin)counts.pinReads++;else counts.statusReads++;
  const p=profiles.find(p=>p.employeeId===values[0]);
  if(!p||(pin&&(!p.active||!p.hasPin||hashes.get(p.employeeId)!==values[1])))return {rowCount:0,rows:[]};
  return {rowCount:1,rows:[{id:p.employeeId,active:p.active}]};
 },async end(){closed=true;credentials.clear();hashes.clear();limits.clear();}};
 try{
  const ssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore',timeout:10000});
  ssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Disposable HC Fixture CA','-keyout','ca.key','-out','ca.pem');
  for(const n of ['server','client']){
   ssl('req','-newkey','rsa:2048','-nodes','-subj','/CN='+n,'-keyout',n+'.key','-out',n+'.csr',...(n==='server'?['-addext','subjectAltName=IP:127.0.0.1']:[]));
   ssl('x509','-req','-in',n+'.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','1','-copy_extensions','copy','-out',n+'.pem');
  }
  const read=n=>readFileSync(join(dir,n),'utf8'),ca=read('ca.pem');
  // Literal non-resolving URLs used only for existing restricted-pool option validation.
  // This function never loads a real pg driver or reads process.env.
  const fixtureEnvironment={HC_SECURE_IDENTITY_ENABLED:'true',DATABASE_URL:'postgresql://fixture_owner:unused@fixture.invalid/hc_test',HC_SECURE_IDENTITY_DATABASE_URL:'postgresql://fixture_identity:unused@fixture.invalid/hc_test',HC_SECURE_IDENTITY_DATABASE_CA:ca,HC_SECURE_IDENTITY_EMPLOYEE_IDS:JSON.stringify(profiles.map(p=>p.employeeId)),HC_SECURE_IDENTITY_SERVICE_SECRET:credential,HC_SECURE_IDENTITY_THROTTLE_SECRET:throttle,HC_SECURE_IDENTITY_AUDIENCE:audience};
  listener=await startIdentityLoopback({environment:fixtureEnvironment,createPool:()=>pool,pinHash,tls:{ca,cert:read('server.pem'),key:read('server.key')},peerFingerprint:new X509Certificate(read('client.pem')).fingerprint256});
  const identity=createIdentityClient({enabled:true,origin:listener.origin,ca,cert:read('client.pem'),key:read('client.key'),credential,audience});
  if(typeof identity?.verifyPin!=='function'||typeof identity?.checkActive!=='function')throw Error('Existing Security identity client unavailable');
  // No transport credentials are returned. PIN retrieval is for the trusted test harness only;
  // it is not a route, not a browser capability and not for logging. Labels are scenarios, not grants.
  let closing;
  return Object.freeze({identity,profiles,fixturePin:employeeId=>closed?null:credentials.get(employeeId)??null,metrics:()=>Object.freeze({...counts}),close(){return closing??=(async()=>{try{await listener.close();}finally{await pool.end();rmSync(dir,{recursive:true,force:true});}})();}});
 }catch(error){try{await listener?.close();}finally{await pool.end();rmSync(dir,{recursive:true,force:true});}throw Error('Development PIN fixture unavailable',{cause:error});}
}
