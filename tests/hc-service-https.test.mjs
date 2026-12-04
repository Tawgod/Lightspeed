import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {createHcServiceEnvelopeClient,createHcServiceEnvelopeReceiver} from '../services/security/hcServiceEnvelope.mjs';
import {createHcServiceHttpsExchange,createHcServiceHttpsHandler} from '../services/security/hcServiceHttps.mjs';
const path='/internal/hc/pin/authority-envelope/v1';
test('real HTTPS envelope mount: exact route, opaque body, no redirects, denial and replay',async()=>{
 const used=new Set(),config={linkId:'test-link',kid:'v1',caller:'web',owner:'secure',requestKey:randomBytes(32),responseKey:randomBytes(32),operations:['preflight','authenticatePin']};let wire,calls=0,requestCount=0;
 const receiver=createHcServiceEnvelopeReceiver({...config,isCurrent:()=>true,consumeNonce:({requestId})=>{if(used.has(requestId))return false;used.add(requestId);return true},dispatch:({operation,body})=>{calls++;return {operation,body}}});
 const handler=createHcServiceHttpsHandler({path,receiver});
 const server=createServer({key:readFileSync('cert/key.pem'),cert:readFileSync('cert/cert.pem')},async(req,res)=>{requestCount++;if(await handler(req,res))return;if(req.url==='/internal/hc/redirect'){res.writeHead(302,{Location:path});res.end()}else{res.writeHead(404);res.end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='https://127.0.0.1:'+server.address().port;
 const transport=createHcServiceHttpsExchange({origin,path});const client=createHcServiceEnvelopeClient({...config,isCurrent:()=>true,exchange:w=>{wire=w;return transport.exchange(w)}});
 const redirect=createHcServiceHttpsExchange({origin,path:'/internal/hc/redirect'});
 try{assert.deepEqual(await client.call('authenticatePin',{pin:'0123'}),{operation:'authenticatePin',body:{pin:'0123'}});assert.equal(wire.includes('0123'),false);assert.equal(calls,1);await assert.rejects(transport.exchange(wire));assert.equal(calls,1);const n=requestCount;await assert.rejects(redirect.exchange(wire));assert.equal(requestCount,n+1);assert.equal(calls,1);assert.throws(()=>createHcServiceHttpsExchange({origin:'http://127.0.0.1',path}));assert.throws(()=>createHcServiceHttpsExchange({origin,path:path+'?x=1'}));assert.equal(await handler({url:'/HobbyCorner/'},{}),false)}finally{redirect.close();client.close();transport.close();receiver.close();await new Promise(r=>server.close(r))}
});
