// Fixed Secure-to-Core service link. Reuses the Security-owned JWE and HTTPS
// transport, no vendor credentials, browser session, lease or generic relay.
import {createHcServiceEnvelopeClient,createHcServiceEnvelopeReceiver} from './hcServiceEnvelope.mjs';
import {createHcServiceHttpsExchange,createHcServiceHttpsHandler} from './hcServiceHttps.mjs';
export const hcCoreReadProfile=Object.freeze({linkId:'hc-secure-core-read-v1',caller:'hc-secure',owner:'hc-core',operation:'core.product.read.v1',path:'/internal/hc/core/product-read-envelope/v1',origin:'https://lightspeed-api-production-c087.up.railway.app'});
const targets=Object.freeze({secure:{project:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environment:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',service:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'},core:{project:'f7e91de7-43f6-472e-b4ca-46b0623f8e0e',environment:'c562fbb2-8431-4beb-834d-6938b3a2ad10',service:'ed2adc5f-686b-4cc7-98d8-15e50b4efe95'}});
const fail=()=>Error('CORE_READ_LINK_UNAVAILABLE');
function target(e,side){const t=targets[side];return e.RAILWAY_PROJECT_ID===t.project&&e.RAILWAY_ENVIRONMENT_ID===t.environment&&e.RAILWAY_SERVICE_ID===t.service}
export function readHcCoreReadKeys(e){
 const kid=e.HC_CORE_READ_LINK_KID,rq=e.HC_CORE_READ_REQUEST_KEY_HEX,rs=e.HC_CORE_READ_RESPONSE_KEY_HEX;
 const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(typeof kid!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(kid)||!hex(rq)||!hex(rs)||rq===rs)throw fail();
 for(const [name,v] of Object.entries(e))if((name.startsWith('HC_PIN_')||name.startsWith('HC_OPERATIONS_'))&&name.endsWith('_KEY_HEX')&&(v===rq||v===rs))throw fail();
 const p=hcCoreReadProfile;
 return {linkId:p.linkId,caller:p.caller,owner:p.owner,kid,requestKey:Buffer.from(rq,'hex'),responseKey:Buffer.from(rs,'hex'),operations:[p.operation]}
}
export function createHcActualCoreReadClient({environment:e,verifyLink}={}){
 if(!target(e,'secure')||typeof verifyLink!=='function')throw fail();
 const cfg=readHcCoreReadKeys(e),transport=createHcServiceHttpsExchange({origin:hcCoreReadProfile.origin,path:hcCoreReadProfile.path,timeoutMs:3500});
 const client=createHcServiceEnvelopeClient({...cfg,isCurrent:()=>verifyLink(cfg.linkId,cfg.kid),exchange:transport.exchange});
 return Object.freeze({call:client.call,close(){client.close();transport.close()}})
}
export function createHcActualCoreReadMount({environment:e,verifyLink,consumeNonce,dispatch,now=Date.now}={}){
 if(!target(e,'core')||![verifyLink,consumeNonce,dispatch,now].every(f=>typeof f==='function'))throw fail();
 const cfg=readHcCoreReadKeys(e);
 const receiver=createHcServiceEnvelopeReceiver({...cfg,now,isCurrent:()=>verifyLink(cfg.linkId,cfg.kid),consumeNonce,dispatch});
 return Object.freeze({handle:createHcServiceHttpsHandler({path:hcCoreReadProfile.path,receiver}),close:receiver.close});
}
