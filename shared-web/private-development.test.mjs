import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import https from 'node:https';
import {startPrivateDevelopment} from './private-development.mjs';
export async function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'hc-web-r1-'));
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',join(dir,'key'),' -out'.trim(),join(dir,'cert')],{stdio:'ignore'});
 const cert=readFileSync(join(dir,'cert')),key=readFileSync(join(dir,'key'));
 let offset=0;
 const f=await startPrivateDevelopment({enabled:true,environment:'test',tls:{key,cert},now:()=>Date.now()+offset});
 t.after(async()=>{await f.close();rmSync(dir,{recursive:true,force:true})});
 function request(path,{method='GET',cookie,body,origin=f.origin,headers={}}={}){
  const data=body===undefined?undefined:JSON.stringify(body);
  return new Promise((resolve,reject)=>{const req=https.request(f.origin+'/HobbyCorner'+path,{method,ca:cert,headers:{...(cookie?{Cookie:cookie}:{}),...(method==='POST'?{Origin:origin,'X-HC-Action':'1'}:{}),...(data?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)}:{}),...headers}},res=>{let text='';res.on('data',x=>text+=x);res.on('end',()=>{let body;try{body=JSON.parse(text)}catch{body=text}resolve({status:res.statusCode,headers:res.headers,body})})});req.on('error',reject);req.end(data)});
 }
 const login=async id=>request('/session/login',{method:'POST',body:{employeeId:id,pin:f.fixturePin(id)??'0000'}});
 return {...f,request,login,advance:ms=>offset+=ms};
}
const api='/tools/product-manager/api/hc/v1';
test('R1 default closed; exact owner login, cookie, protected Core HTTP, revocation',async t=>{
 assert.equal(await startPrivateDevelopment(),null);assert.equal(await startPrivateDevelopment({enabled:true,environment:'production'}),null);
 const f=await setup(t);
 assert.equal((await f.request(api+'/products/P?variantId=V')).status,401);
 assert.equal((await f.request('/session/login',{method:'POST',origin:'https://other.invalid',body:{employeeId:'91001',pin:f.fixturePin('91001')}})).status,403);
 assert.equal((await f.request('/',{headers:{'X-Forwarded-For':'127.0.0.1'}})).status,403);
 const l=await f.login('91001');assert.equal(l.status,200);assert.deepEqual(l.body,{status:'AUTHENTICATED'});
 const set=l.headers['set-cookie'][0];assert.match(set,/; Secure; HttpOnly; SameSite=Strict/);const cookie=set.split(';')[0];
 assert.equal((await f.request('/tools/product-manager/',{cookie})).status,200);
 const search=await f.request(api+'/catalog/lookup?kind=UPC&value=0001',{cookie});assert.equal(search.status,200);assert.equal(search.body.data.candidates[0].productId,'P');
 const select=await f.request(api+'/catalog/selection?productId=P&variantId=V',{cookie});assert.equal(select.status,200);
 const product=await f.request(api+'/products/P?variantId=V',{cookie});assert.equal(product.status,200);assert.equal(product.body.data.retail.amount,'12.50');assert.doesNotMatch(JSON.stringify(product.body),/fixture-vendor/);
 assert.equal((await f.request(api+'/products/P',{method:'POST',cookie})).status,405);
 assert.equal((await f.request(api+'/customers/search?q=Demo',{cookie})).status,404);
 const restricted=await f.login('91003');assert.equal(restricted.status,200);const rc=restricted.headers['set-cookie'][0].split(';')[0];
 assert.equal((await f.request('/tools/product-manager/',{cookie:rc})).status,403);
 assert.equal((await f.request(api+'/products/P?variantId=V',{cookie:rc})).status,403);
 assert.equal((await f.login('91004')).status,401);assert.equal((await f.login('91005')).status,401);
 assert.equal(f.withdrawEmployee('91001'),true);
 assert.equal((await f.request('/session/status',{cookie})).status,401);
 assert.equal((await f.request(api+'/products/P?variantId=V',{cookie})).status,401);
 const b=await f.login('91002');const bc=b.headers['set-cookie'][0].split(';')[0];f.advance(901000);
 assert.equal((await f.request('/session/status',{cookie:bc})).status,401);
 t.diagnostic('R1 sanitized metrics '+JSON.stringify(f.metrics()));
});
