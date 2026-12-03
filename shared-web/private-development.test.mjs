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
 const login=async id=>request('/private/session/login',{method:'POST',body:{employeeId:id,pin:f.fixturePin(id)??'0000'}});
 return {...f,request,login,advance:ms=>offset+=ms};
}
const api='/tools/product-manager/api/hc/v1';
test('R1 default closed; exact owner login, cookie, protected Core HTTP, revocation',async t=>{
 assert.equal(await startPrivateDevelopment(),null);assert.equal(await startPrivateDevelopment({enabled:true,environment:'production'}),null);
 const f=await setup(t);
 assert.equal((await f.request(api+'/products/P?variantId=')).status,401);
 assert.equal((await f.request('/private/session/login',{method:'POST',origin:'https://other.invalid',body:{employeeId:'91001',pin:f.fixturePin('91001')}})).status,403);
 assert.equal((await f.request('/',{headers:{'X-Forwarded-For':'127.0.0.1'}})).status,403);
 const l=await f.login('91001');assert.equal(l.status,200);assert.equal(l.body.status,'AUTHENTICATED');assert.equal(l.body.session.employeeId,'91001');
 const set=l.headers['set-cookie'][0];assert.match(set,/^__Host-hc-dev-session=/);assert.match(set,/; Secure; HttpOnly; SameSite=Strict/);const cookie=set.split(';')[0];
 assert.equal((await f.request('/tools/product-manager/',{cookie})).status,200);
 const search=await f.request(api+'/catalog/lookup?kind=UPC&value=0001',{cookie});assert.equal(search.status,200);assert.equal(search.body.data.candidates[0].productId,'P');
 const select=await f.request(api+'/catalog/selection?productId=P&variantId=',{cookie});assert.equal(select.status,200);
 const product=await f.request(api+'/products/P?variantId=',{cookie});assert.equal(product.status,200);assert.equal(product.body.data.retail.amount,'5.00');assert.doesNotMatch(JSON.stringify(product.body),/fixture-vendor/);
 assert.equal((await f.request(api+'/products/P',{method:'POST',cookie})).status,405);
 assert.equal((await f.request(api+'/customers/search?q=Demo',{cookie})).status,404);const refs=await f.request(api+'/categories',{cookie});assert.equal(refs.status,200);assert.equal(refs.body.data[0].id,'CAT');for(const slug of ['inventory-counting','product-scanner'])assert.equal((await f.request('/tools/'+slug+'/api/hc/v1/catalog/lookup?kind=UPC&value=0001',{cookie})).status,200);
 const restricted=await f.login('91003');assert.equal(restricted.status,200);const rc=restricted.headers['set-cookie'][0].split(';')[0];
 assert.equal((await f.request('/tools/product-manager/',{cookie:rc})).status,403);
 assert.equal((await f.request(api+'/products/P?variantId=',{cookie:rc})).status,403);
 assert.equal((await f.login('91004')).status,401);assert.equal((await f.login('91005')).status,401);
 assert.equal(f.withdrawEmployee('91001'),true);
 assert.equal((await f.request('/private/session',{cookie})).status,401);
 assert.equal((await f.request(api+'/products/P?variantId=',{cookie})).status,401);
 const b=await f.login('91002');const bc=b.headers['set-cookie'][0].split(';')[0];f.advance(901000);
 assert.equal((await f.request('/private/session',{cookie:bc})).status,401);
 t.diagnostic('R1 sanitized metrics '+JSON.stringify(f.metrics()));
});

if(process.env.HC_WEB_R1_BROWSER==='1'){
 for(const width of [1280,390])test('R1 actual Chromium private PM and central withdrawal '+width,async t=>{
  const f=await setup(t);
  const {spawn}=await import('node:child_process');
  await new Promise((resolve,reject)=>{
   const child=spawn(process.env.HC_WEB_R1_PYTHON||'python3',['shared-web/private-development-browser.py'],{stdio:['pipe','pipe','pipe']});
   let lines='',output='',failed=false;
   const timer=setTimeout(()=>{failed=true;child.kill();reject(Error('Private browser timeout'))},45000);
   child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{
    lines+=chunk;let i;while((i=lines.indexOf('\n'))!==-1){const line=lines.slice(0,i);lines=lines.slice(i+1);if(line==='REVOKE_NOW'){if(!f.withdrawEmployee('91001')){failed=true;child.kill();reject(Error('Fixture withdrawal failed'));}}else if(line.startsWith('PASS R1 '))output+=line;else if(line.startsWith('FAIL_STAGE '))output+=line;}
   });
   child.stderr.resume(); // Never reproduce a browser trace containing test PIN input.
   child.on('error',()=>{clearTimeout(timer);reject(Error('Private browser unavailable'))});
   child.on('close',code=>{clearTimeout(timer);if(failed)return;if(code===0&&output.startsWith('PASS R1 ')){t.diagnostic(output);resolve()}else reject(Error('Private browser failed: '+output))});
   child.stdin.end(JSON.stringify({origin:f.origin,width,pin:f.fixturePin('91001')}));
  });
  assert.equal(f.metrics().statusReads,0);
  assert.equal(f.metrics().permissionLoads,1);
 });
}

test('Security reciprocal host withdrawal invalidates already-bound context and preserves route-derived scope',async()=>{
 const {createAlphaPrivateBindings}=await import('../.core-source/services/lightspeed/alphaPrivateHost.mjs');
 let admitted=true;
 const b=createAlphaPrivateBindings({origin:'https://private.example.invalid',basePath:'/HobbyCorner',tenant:'hc-development-fixture',audience:'hc-dev-fixture',admitHost:()=>admitted?{site:'store',device:'desk',generation:'g1'}:null});
 const req={url:'/HobbyCorner/tools/product-manager/api/hc/v1/catalog/lookup?value=0001',headers:{host:'private.example.invalid','x-tool':'scanner'}};
 assert.ok(await b.bind(req));assert.equal(b.resolveTool(req),'products');
 req.url='/api/hc/v1/catalog/lookup?value=0001';assert.ok(await b.verifyContext(req));assert.equal(b.resolveTool(req),'products');
 admitted=false;assert.equal(await b.verifyContext(req),null);assert.equal(await b.verifyHostAdmission(req),false);b.release(req);assert.equal(b.resolveTool(req),null);
});

test('Scanner exact owner read consumer through canonical HTTP, automatic identifier and detail',async t=>{const f=await setup(t);const l=await f.login('91001');assert.equal(l.status,200);const cookie=l.headers['set-cookie'][0].split(';')[0];const {createPublicScannerLookup}=await import('../.scanner-source/extension/product-scanner/scanner-public-lookup.mjs');const prefix='/tools/product-scanner/api/hc/v1';const lookup=createPublicScannerLookup({request:async(op,q)=>{const path=op==='product.read'?'/products/'+q.productId:{'catalog.lookup':'/catalog/lookup','catalog.name':'/catalog/search','catalog.selection':'/catalog/selection'}[op];const query=new URLSearchParams(op==='product.read'?{variantId:q.variantId}:q);const response=await f.request(prefix+path+'?'+query,{cookie});t.diagnostic('Scanner fixture '+op+' status '+response.status+' result '+(response.body?.data?.status??response.body?.error?.code??'detail')+' active '+String(response.body?.data?.candidates?.[0]?.active)+' complete '+String(response.body?.complete)+' detail-target '+String(op==='product.read'&&response.body?.data?.productId===q.productId&&response.body?.data?.variantId===(q.variantId===''?null:q.variantId)));return response.body}});const selected=await lookup.search('0001');assert.equal(selected.status,'SELECTED');assert.equal(selected.selected.productId,'P');const detail=await lookup.details();assert.equal(detail.status,'DETAIL_PARTIAL');assert.equal(detail.fields.retail.amount,'5.00');assert.equal((await f.request(prefix+'/categories',{cookie})).status,403);assert.equal(f.metrics().permissionLoads,1);});
