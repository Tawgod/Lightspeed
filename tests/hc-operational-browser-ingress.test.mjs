import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createHcOperationalBrowserOwner} from '../services/security/hcOperationalBrowserOwner.mjs';
import {createHcOperationalBrowserGateway} from '../services/security/hcOperationalBrowserGateway.mjs';
import {createHcServiceEnvelopeClient} from '../services/security/hcServiceEnvelope.mjs';
import {hcOperationsProfile,readHcOperationsKeys} from '../services/security/hcOperationalBrowserContract.mjs';
import {createHcAdminBoundary} from '../services/security/hcAdminBoundary.mjs';
const origin='https://timcorp-projects.com',base='/HobbyCorner/private/security/',product='/HobbyCorner/tools/product-manager/api/hc/v1/products/P?variantId=';
const session=randomBytes(32).toString('base64url'),device=randomBytes(32).toString('base64url'),pending=randomBytes(32).toString('base64url'),fp=createHash('sha256').update(device).digest('hex'),pendingFp=createHash('sha256').update(pending).digest('hex'),id=randomUUID();
const env={HC_OPERATIONS_GATEWAY_KID:'fixture-ops',HC_OPERATIONS_GATEWAY_REQUEST_KEY_HEX:randomBytes(32).toString('hex'),HC_OPERATIONS_GATEWAY_RESPONSE_KEY_HEX:randomBytes(32).toString('hex')};
function request(path,{method='GET',token=session,deviceToken=device,action='1',site='same-origin',body,host=origin}={}){
 const raw=body===undefined?undefined:JSON.stringify(body);
 return new Request(host+path,{method,headers:{'sec-fetch-site':site,...(action?{'x-hc-action':action}:{}),...(method==='POST'?{'origin':origin,'content-type':'application/json','content-length':String(Buffer.byteLength(raw??''))}:{}),cookie:['other=discard',...(token?['__Secure-hc-session='+token]:[]),...(deviceToken?['__Secure-hc-device='+deviceToken]:[])].join('; ')},...(raw!==undefined?{body:raw}:{})})
}
async function rig(t){
 let current=true,active=true,adminGrant=true,domainGrant=true,calls=0,requests=0,adminCalls=0,started=false,last;
 const seen=new Set();
 const admission={verifyLink:async(id,kid)=>current&&id===hcOperationsProfile.linkId&&kid===env.HC_OPERATIONS_GATEWAY_KID,consumeReplay:async({linkId,requestId})=>{const key=linkId+requestId;if(seen.has(key))return false;seen.add(key);return true},readEnrollment:async f=>active&&f===fp?{fingerprint:f,active:true,site:'store',device:'Wedge',generation:'g1',notAfter:Date.now()+20000}:null};
 const denied=()=>({status:'DENIED'}),check=c=>c.token===session&&c.scope?.device==='Wedge'&&adminGrant;
 const admin={requestDevice:async(c)=>{assert.deepEqual(c,{unadmitted:true,bucket:'canonical-gateway-enrollment'});requests++;started=true;return {status:'PENDING',requestId:id,expiresAt:Date.now()+900000,deviceCookie:pending}},requestStatus:async c=>c.deviceCookie===pending?{status:'PENDING',requestId:id,expiresAt:Date.now()+900000}:denied(),list:async c=>{adminCalls++;return check(c)?{status:'OK',devices:[],pending:[]}:denied()},preview:async()=>denied(),confirm:async()=>denied(),changeStatus:async()=>denied()};
 const owner=createHcOperationalBrowserOwner({environment:env,admission,verifyEnrollmentStart:async({fingerprint})=>!fingerprint||fingerprint!==pendingFp||!started,createAdminBoundary:({admit})=>createHcAdminBoundary({enabled:true,deviceAdmin:admin,roleMetadata:{list:async()=>denied(),options:async()=>denied(),preview:async()=>denied()},rolePublisher:{confirm:async()=>denied(),changeStatus:async()=>denied()},admit}),domainConsumer:{execute:async q=>{calls++;assert.equal(q.token,session);assert.equal(q.scope.device,'Wedge');assert.equal(q.routeId,'pm-first-product-read');return domainGrant&&q.input.id==='P'&&q.input.variantId===null?{status:'AUTHORIZED',data:{version:'hc.alpha.read/1',readOnly:true,data:{productId:'P',variantId:null,name:'Fixture'}}}:denied()}}});
 // Real HTTP receiver and actual encrypted protocol, isolated loopback only.
 const server=createServer(async(req,res)=>{if(!await owner.handle(req,res)){res.writeHead(404);res.end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+hcOperationsProfile.path;
 const link=createHcServiceEnvelopeClient({...readHcOperationsKeys(env),isCurrent:()=>true,exchange:async wire=>{last=wire;const r=await fetch(url,{method:'POST',headers:{'content-type':'application/jose'},body:wire});assert.equal(r.status,200);return r.text()}});
 t.after(()=>{link.close();owner.close();server.closeAllConnections();server.close()});
 return {gateway:createHcOperationalBrowserGateway({link}),replay:()=>owner.accept(last),counts:()=>({calls,requests,adminCalls}),withdraw:()=>{current=false},disableDevice:()=>{active=false},denyAdmin:()=>{adminGrant=false},denyDomain:()=>{domainGrant=false}}
}
test('literal product read through actual HTTP and encrypted envelope; denial, replay, no unrelated route',async t=>{
 const r=await rig(t);const p=await r.gateway.handle(request(product,{action:''}));assert.equal(p.status,200);assert.equal((await p.json()).data.name,'Fixture');assert.equal(p.headers.get('set-cookie'),null);
 assert.equal(await r.replay(),null);assert.equal(r.counts().calls,1);
 assert.equal((await r.gateway.handle(request(product,{deviceToken:''}))).status,403);assert.equal((await r.gateway.handle(request(product,{site:'cross-site'}))).status,403);assert.equal(await r.gateway.handle(request(product+'&extra=1')),null);
 assert.equal(await r.gateway.handle(request('/HobbyCorner/api/hc/v1/products/P?variantId=')),null);
 r.denyDomain();assert.equal((await r.gateway.handle(request(product))).status,403);r.disableDevice();assert.equal((await r.gateway.handle(request(product))).status,403);assert.equal(r.counts().calls,2)
});
test('unadmitted request and pending-only status, current device protected admin, no duplicate request',async t=>{
 const r=await rig(t),entry={method:'POST',body:{site:'store',label:'Fixture'},token:'',deviceToken:''};
 const p=await r.gateway.handle(request(base+'device/request',entry));assert.equal(p.status,200);const data=await p.json();assert.equal(data.status,'PENDING');assert.equal(Object.hasOwn(data,'deviceCookie'),false);assert.match(p.headers.get('set-cookie'),/^__Secure-hc-device=/);assert.ok(p.headers.get('set-cookie').includes('HttpOnly; SameSite=Strict'));
 assert.equal((await r.gateway.handle(request(base+'device/status',{token:'',deviceToken:pending}))).status,200);
 assert.equal((await r.gateway.handle(request(base+'device/request',{...entry,deviceToken:pending}))).status,403);
 assert.equal((await r.gateway.handle(request(base+'device/request',{...entry,deviceToken:device}))).status,403);
 assert.equal((await r.gateway.handle(request(base+'devices',{token:'',deviceToken:pending}))).status,403);
 assert.equal((await r.gateway.handle(request(base+'devices'))).status,200);
 r.denyAdmin();assert.equal((await r.gateway.handle(request(base+'devices'))).status,403);assert.deepEqual(r.counts(),{calls:0,requests:1,adminCalls:2});
 assert.equal((await r.gateway.handle(request(base+'devices',{action:''}))).status,403);
 r.withdraw();assert.equal((await r.gateway.handle(request(base+'devices'))).status,503)
});
test('not configured is closed; separate gateway keys cannot reuse existing PIN key',async()=>{
 const g=createHcOperationalBrowserGateway();assert.equal((await g.handle(request(product))).status,503);assert.equal(await g.handle(request('/HobbyCorner/private/session')),null);
 assert.throws(()=>readHcOperationsKeys({...env,HC_PIN_GATEWAY_KEY_HEX:env.HC_OPERATIONS_GATEWAY_REQUEST_KEY_HEX}))
});

test('Core pair uses exact service target, independent keys and only its reviewed operation',async()=>{
 const {readHcCoreReadKeys,createHcActualCoreReadClient,createHcActualCoreReadMount,hcCoreReadProfile}=await import('../services/security/hcCoreReadLink.mjs');
 const {createHcOperationalProductPorts}=await import('../services/security/hcOperationalProductPorts.mjs');
 assert.equal(typeof createHcOperationalProductPorts,'function');
 const e={HC_CORE_READ_LINK_KID:'fixture',HC_CORE_READ_REQUEST_KEY_HEX:randomBytes(32).toString('hex'),HC_CORE_READ_RESPONSE_KEY_HEX:randomBytes(32).toString('hex')};
 assert.deepEqual(readHcCoreReadKeys(e).operations,[hcCoreReadProfile.operation]);
 assert.throws(()=>readHcCoreReadKeys({...e,HC_OPERATIONS_GATEWAY_REQUEST_KEY_HEX:e.HC_CORE_READ_REQUEST_KEY_HEX}));
 assert.throws(()=>createHcActualCoreReadClient({environment:e,verifyLink:()=>true}));
 assert.throws(()=>createHcActualCoreReadMount({environment:e,verifyLink:()=>true,consumeNonce:()=>true,dispatch:()=>null}));
});
