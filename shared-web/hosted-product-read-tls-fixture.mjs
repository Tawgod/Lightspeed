// Disposable reciprocal test only. No actual enrollment, credentials, or deployment.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,X509Certificate} from 'node:crypto';

export async function makeHostedDeviceTlsFixture({deployment,origin,isCurrent,t}){
 const {createHcPrivateDeviceIngress}=await import('../.security-source/services/security/hcPrivateDeviceIngress.mjs');
 const dir=mkdtempSync(join(tmpdir(),'hc-web-direct-tls-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const run=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'});
 const file=n=>readFileSync(join(dir,n));
 const ca=n=>run('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN='+n,'-keyout',n+'.key','-out',n+'.crt');
 const cert=(n,issuer)=>{run('req','-new','-newkey','rsa:2048','-nodes','-subj','/CN='+n,'-keyout',n+'.key','-out',n+'.csr');run('x509','-req','-in',n+'.csr','-CA',issuer+'.crt','-CAkey',issuer+'.key','-CAcreateserial','-days','1','-out',n+'.crt')};
 ca('fixture-ca');ca('foreign-ca');for(const n of ['localhost','store','home','unenrolled'])cert(n,'fixture-ca');cert('foreign','foreign-ca');
 const fingerprint=n=>createHash('sha256').update(new X509Certificate(file(n+'.crt')).raw).digest('hex');
 const enrollments=new Map(['store','home'].map(n=>[fingerprint(n),{fingerprint:fingerprint(n),active:true,site:n,device:n+'-pc',generation:'g1',notAfter:Date.now()+300000}]));
 const ingress=createHcPrivateDeviceIngress({enabled:true,environment:'test',deployment,origin,tls:{key:file('localhost.key'),cert:file('localhost.crt'),ca:file('fixture-ca.crt')},readEnrollment:f=>enrollments.get(f),isCurrent});
 if(!ingress)throw Error('Owner TLS fixture unavailable');
 return Object.freeze({ports:ingress,requestOptions:(n='store')=>({servername:'localhost',ca:file('fixture-ca.crt'),agent:false,...(n?{cert:file(n+'.crt'),key:file(n+'.key')}:{})}),revoke:n=>{const r=enrollments.get(fingerprint(n));if(r)r.active=false;},clientCertificates:n=>[{origin,certPath:join(dir,n+'.crt'),keyPath:join(dir,n+'.key')}]});
}
