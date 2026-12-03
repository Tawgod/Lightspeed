import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,X509Certificate} from 'node:crypto';
import {request} from 'node:https';
import {createHcPrivateDeviceIngress as make} from '../services/security/hcPrivateDeviceIngress.mjs';
const deployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
const dir=mkdtempSync(join(tmpdir(),'hc-device-tls-'));
const openssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'});
const file=n=>readFileSync(join(dir,n));
function ca(n){openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','2','-subj',`/CN=${n}`,'-keyout',`${n}.key`,'-out',`${n}.crt`);}
function cert(n,issuer){openssl('req','-new','-newkey','rsa:2048','-nodes','-subj',`/CN=${n}`,'-keyout',`${n}.key`,'-out',`${n}.csr`);openssl('x509','-req','-in',`${n}.csr`,'-CA',`${issuer}.crt`,'-CAkey',`${issuer}.key`,'-CAcreateserial','-days','2','-out',`${n}.crt`);}
ca('private-ca');ca('foreign-ca');for(const n of ['localhost','store','home','unenrolled'])cert(n,'private-ca');cert('foreign','foreign-ca');
const fingerprint=n=>createHash('sha256').update(new X509Certificate(file(n+'.crt')).raw).digest('hex');
const enrollments=new Map(['store','home'].map(n=>[fingerprint(n),{fingerprint:fingerprint(n),active:true,site:n,device:n+'-pc',generation:'g1',notAfter:Date.now()+600000}]));
const origin='https://localhost';let current=true,reads=0,handled=0,withdrawDuring=false;
const options={enabled:true,environment:'test',deployment,origin,tls:{key:file('localhost.key'),cert:file('localhost.crt'),ca:file('private-ca.crt')},readEnrollment:async f=>{reads++;return enrollments.get(f);},isCurrent:async()=>current};
const ingress=make(options);
const server=ingress.createTransportServer(async(req,res)=>{handled++;const first=await ingress.admitHost(req);if(withdrawDuring){const row=enrollments.get(fingerprint('store'));row.active=false;}const final=await ingress.admitHost(req);res.writeHead(first&&final?200:403,{'Content-Type':'application/json'});res.end(JSON.stringify(final));});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
const get=(n,headers={})=>new Promise((resolve,reject)=>{const req=request({host:'127.0.0.1',servername:'localhost',port,ca:file('private-ca.crt'),...(n?{cert:file(n+'.crt'),key:file(n+'.key')}:{}) ,method:'GET',path:'/private/session/roster',agent:false,headers:{host:'localhost',...headers}},res=>{let body='';res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(body)}));});req.on('error',reject);req.end();});
test('real HTTPS: admitted store and home devices carry separate server-owned contexts',async()=>{assert.deepEqual(await get('store'),{status:200,body:{site:'store',device:'store-pc',generation:'g1'}});assert.deepEqual(await get('home'),{status:200,body:{site:'home',device:'home-pc',generation:'g1'}});});
test('TLS rejects no certificate and untrusted CA; enrolled CA alone not sufficient',async()=>{const before=handled;await assert.rejects(get(null));await assert.rejects(get('foreign'));assert.equal((await get('unenrolled')).status,403);assert.equal(handled,before);});
test('forwarding headers cannot impersonate device; wrong origin and host denied',async()=>{assert.equal((await get('home',{'x-forwarded-for':'127.0.0.1','x-device':'store-pc','x-client-cert':file('store.crt').toString('base64')})).body.device,'home-pc');assert.equal((await get('store',{host:'wrong'})).status,403);assert.equal((await get('store',{origin:'https://other.example'})).status,403);assert.equal((await get('store',{'sec-fetch-site':'cross-site'})).status,403);});
test('current enrollment revocation, expiration and generation change are enforced',async()=>{const row=enrollments.get(fingerprint('store'));row.active=false;assert.equal((await get('store')).status,403);row.active=true;row.generation='g2';assert.equal((await get('store')).body.generation,'g2');const expires=row.notAfter;row.notAfter=Date.now()-1;assert.equal((await get('store')).status,403);row.notAfter=expires;current=false;assert.equal((await get('store')).status,403);current=true;});
test('mid-request withdrawal denies final check; fake request and duplicate listener deny',async()=>{withdrawDuring=true;assert.equal((await get('store')).status,403);withdrawDuring=false;enrollments.get(fingerprint('store')).active=true;assert.equal(await ingress.admitHost({headers:{host:'localhost'},socket:{encrypted:true,authorized:true,getPeerCertificate:()=>({raw:new X509Certificate(file('store.crt')).raw})}}),null);assert.throws(()=>ingress.createTransportServer(()=>{}));assert.ok(reads>0);});
test('disabled/wrong target/invalid TLS configuration cannot start',()=>{assert.equal(make({...options,enabled:false}),null);assert.equal(make({...options,environment:'production'}),null);assert.throws(()=>make({...options,deployment:{...deployment,environmentId:'other'}}));assert.throws(()=>make({...options,tls:{...options.tls,ca:undefined}}));});
test.after(async()=>{await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});});

test('retired or cross-project deployment pairs denied before TLS creation',()=>{for(const invalid of [{projectId:'c9c7d020-6fce-4b53-b308-8e7034c0b046',environmentId:'7efa9be9-b138-4d1b-872e-9ebba461c5fe'},{projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c'},{...deployment,environmentId:'7efa9be9-b138-4d1b-872e-9ebba461c5fe'},{...deployment,projectId:'c9c7d020-6fce-4b53-b308-8e7034c0b046'},{...deployment,environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c'}])assert.throws(()=>make({...options,deployment:invalid}),/Reviewed direct private TLS ingress required/);});
