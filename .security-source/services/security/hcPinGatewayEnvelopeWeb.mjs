// Timcorp-to-Web JWE mount preserves the existing signed gateway and session engine.
// Only the fixed internal envelope route is exposed; no raw session route fallback.
import {Readable} from 'node:stream';
import {createHcPinLinkMount} from './hcPinLinkProfiles.mjs';
const routes=Object.freeze({'/HobbyCorner/private/session/login':'POST','/HobbyCorner/private/session':'GET','/HobbyCorner/private/session/logout':'POST'});
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fail=()=>Error('PIN_GATEWAY_UNAVAILABLE');
export function createHcPinGatewayEnvelopeWeb({environment,authority,runtime}={}){
 if(![authority?.verifyGatewayLink,authority?.consumeGatewayReplay,authority?.preflight,runtime?.handle,runtime?.close].every(f=>typeof f==='function'))throw fail();
 const mount=createHcPinLinkMount({environment,linkId:'hc-timcorp-web',verifyLink:(_link,kid)=>authority.verifyGatewayLink(kid),
  consumeReplay:({requestId,expiresAt})=>authority.consumeGatewayReplay(requestId,expiresAt),
  async dispatch({operation,body}){
   if(operation==='preflight'){if(!exact(body,[]))throw fail();return await authority.preflight()===true}
   if(operation!=='session'||!exact(body,['method','path','body','cookie','proof','signature'])||!Object.hasOwn(routes,body.path)||routes[body.path]!==body.method||typeof body.body!=='string'||Buffer.byteLength(body.body)>512||typeof body.cookie!=='string'||typeof body.proof!=='string'||typeof body.signature!=='string')throw fail();
   const bytes=Buffer.from(body.body),login=body.path.endsWith('/login');
   if(login?bytes.length<1:bytes.length!==0)throw fail();
   const headers={'x-hc-gateway-proof':body.proof,'x-hc-gateway-signature':body.signature,...(body.cookie?{cookie:body.cookie}:{}),...(login?{'content-type':'application/json','content-length':String(bytes.length)}:{})};
   const req=Readable.from(bytes.length?[bytes]:[]);Object.assign(req,{method:body.method,url:body.path,headers,rawHeaders:Object.entries(headers).flat()});
   let status,output,finished=false;const res={headersSent:false,writeHead(s,h){if(this.headersSent)throw fail();this.headersSent=true;status=s;output=h},end(v){if(finished)throw fail();finished=true;this.data=Buffer.isBuffer(v)?v.toString('utf8'):String(v??'')},destroy(){throw fail()}};
   if(await runtime.handle(req,res)!==true||!finished||![200,400,401,403,409,429,503].includes(status)||Buffer.byteLength(res.data)>16384)throw fail();
   const cookie=output?.['Set-Cookie']??output?.['set-cookie']??'';
   if(typeof cookie!=='string'||cookie.length>256)throw fail();
   return {status,body:res.data,cookie};
  }});
 return Object.freeze({handle:mount.handle,async close(){mount.close();await runtime.close()}});
}
