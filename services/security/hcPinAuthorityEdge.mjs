// Fixed encrypted Web-to-Secure mount, no new listener or raw authority route.
import {createHcPinAuthorityDispatcher} from './hcPinAuthorityHandler.mjs';
import {createHcServiceEnvelopeReceiver} from './hcServiceEnvelope.mjs';
import {createHcServiceHttpsHandler} from './hcServiceHttps.mjs';
export const hcPinAuthorityEdgePath='/internal/hc/pin/authority-envelope/v1';
export function createHcPinAuthorityEdge({enabled=false,deployment,tenant,audience,authority,resolveLoginBucket,verifyLink,consumeReplay,kid,requestKey,responseKey,now=Date.now}={}){
 if(enabled!==true)return null;
 if(typeof verifyLink!=='function'||typeof consumeReplay!=='function'||typeof authority?.legacyIdentity?.reserveAndVerifyPin!=='function'||typeof authority?.verifyGatewayLink!=='function'||typeof authority?.consumeGatewayReplay!=='function')throw Error('Reviewed combined PIN authority required');
 const dispatcher=createHcPinAuthorityDispatcher({enabled,deployment,tenant,audience,authority,resolveLoginBucket,now,ownerLocalBrowser:authority.ownerLocalBrowser===true});
 const receiver=createHcServiceEnvelopeReceiver({linkId:'hc-web-secure',caller:'hc-tools-web',owner:'hc-secure',kid,requestKey,responseKey,operations:dispatcher.operations,now,
  isCurrent:async op=>await verifyLink(op)===true&&await authority.isCurrent()===true,consumeNonce:consumeReplay,dispatch:dispatcher.dispatch});
 const mount=createHcServiceHttpsHandler({path:hcPinAuthorityEdgePath,receiver});
 return Object.freeze({handle:mount,close:receiver.close,ownerLocalRuntime:dispatcher.ownerLocalRuntime});
}
