// PIN release's literal link profiles; transport grants do not grant employee operations.
import {createHcServiceEnvelopeClient,createHcServiceEnvelopeReceiver} from './hcServiceEnvelope.mjs';
import {createHcServiceHttpsExchange,createHcServiceHttpsHandler} from './hcServiceHttps.mjs';
const profiles=Object.freeze({
 'hc-web-secure':{prefix:'HC_PIN_WEB_SECURE',caller:'hc-tools-web',owner:'hc-secure',path:'/internal/hc/pin/authority-envelope/v1',operations:['preflight','isCurrent','verifyCaller','readEnrollment','consumeNonce','verifyGatewayLink','consumeGatewayReplay','authenticatePin','authorize','admitLogin','insert','get','readCurrent','touch','expireIfDue','revoke','readState','loadPermissions','readIdleMs']},
 'hc-timcorp-web':{prefix:'HC_PIN_TIMCORP_WEB',caller:'hc-timcorp',owner:'hc-tools-web',path:'/internal/hc/pin/gateway-envelope/v1',origin:'https://hobby-corner-tools-web-development.up.railway.app',operations:['preflight','session']},
 'hc-timcorp-secure':{prefix:'HC_PIN_TIMCORP_SECURE',caller:'hc-timcorp',owner:'hc-secure',path:'/internal/hc/pin/device-envelope/v1',operations:['preflight','readEnrollment','pinOnlyBrowserSession','launchToolRead','launchToolWrite']},
 'hc-secure-orders':{prefix:'HC_PIN_SECURE_ORDERS',caller:'hc-secure',owner:'hc-orders',path:'/internal/hc/pin/orders-envelope/v1',origin:'https://special-orders-test-production.up.railway.app',operations:['preflight','authenticatePin','authorize']},
 'hc-orders-secure':{prefix:'HC_PIN_ORDERS_SECURE',caller:'hc-orders',owner:'hc-secure',path:'/internal/hc/pin/orders-control-envelope/v1',operations:['preflight','isCurrent','reserveInboundNonce','resolveLoginBucket']}
});
const fail=()=>Error('PIN_LINK_UNAVAILABLE');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function readHcPinLink(environment,linkId){
 const p=profiles[linkId];if(!Object.hasOwn(profiles,linkId))throw fail();
 const kid=environment[p.prefix+'_KID'],rq=environment[p.prefix+'_REQUEST_KEY_HEX'],rs=environment[p.prefix+'_RESPONSE_KEY_HEX'];
 if(typeof kid!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(kid)||!hex(rq)||!hex(rs)||rq===rs)throw fail();
 return {linkId,caller:p.caller,owner:p.owner,kid,requestKey:Buffer.from(rq,'hex'),responseKey:Buffer.from(rs,'hex'),path:p.path,operations:[...p.operations],origin:p.origin};
}
export function createHcPinLinkClient({environment,linkId,origin}={}){
 const cfg=readHcPinLink(environment,linkId);let u;
 try{u=new URL(cfg.origin??origin)}catch{throw fail()}
 if(u.protocol!=='https:'||u.origin!==(cfg.origin??origin)||!u.hostname.endsWith('.up.railway.app')||u.port||cfg.origin&&origin&&origin!==cfg.origin)throw fail();
 const transport=createHcServiceHttpsExchange({origin:u.origin,path:cfg.path});let closed=false;
 const c=createHcServiceEnvelopeClient({...cfg,isCurrent:()=>!closed,exchange:transport.exchange});
 return Object.freeze({call:c.call,close(){closed=true;c.close();transport.close()},kid:cfg.kid});
}
export function createHcPinLinkMount({environment,linkId,verifyLink,consumeReplay,dispatch}={}){
 if(![verifyLink,consumeReplay,dispatch].every(f=>typeof f==='function'))throw fail();
 const cfg=readHcPinLink(environment,linkId);
 const receiver=createHcServiceEnvelopeReceiver({...cfg,isCurrent:()=>verifyLink(linkId,cfg.kid),consumeNonce:consumeReplay,dispatch});
 return Object.freeze({handle:createHcServiceHttpsHandler({path:cfg.path,receiver}),close:receiver.close,kid:cfg.kid,path:cfg.path});
}
