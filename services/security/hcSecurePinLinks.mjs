// Existing HC Secure owner: two narrow auxiliary endpoints and existing Orders
// combined client. No reverse proxy or separate replay database.
import {createHcPinLinkClient,createHcPinLinkMount,readHcPinLink} from './hcPinLinkProfiles.mjs';
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fail=()=>Error('PIN_AUTHORITY_UNAVAILABLE');
export function createHcSecurePinLinks({environment,admission,pinOnlyBrowserSession,launchToolRead,launchToolWrite}={}){
 if(!['verifyLink','consumeReplay','readEnrollment','resolveLoginBucket','preflight'].every(k=>typeof admission?.[k]==='function'))throw fail();
 const orders=createHcPinLinkClient({environment,linkId:'hc-secure-orders'});
 const inbound=readHcPinLink(environment,'hc-secure-orders');
 const currentOrders=()=>admission.verifyLink('hc-secure-orders',inbound.kid);
 const common={environment,verifyLink:admission.verifyLink,consumeReplay:admission.consumeReplay};
 const device=createHcPinLinkMount({...common,linkId:'hc-timcorp-secure',async dispatch({operation,body}){
  if(operation==='preflight'&&exact(body,[]))return admission.preflight();
  if(operation==='readEnrollment'&&exact(body,['fingerprint']))return admission.readEnrollment(body.fingerprint);
  if(operation==='pinOnlyBrowserSession'&&typeof pinOnlyBrowserSession==='function')return pinOnlyBrowserSession(body);
  if(operation==='launchToolRead'&&typeof launchToolRead==='function')return launchToolRead(body);
  if(operation==='launchToolWrite'&&typeof launchToolWrite==='function')return launchToolWrite(body);
  throw fail();
 }});
 const control=createHcPinLinkMount({...common,linkId:'hc-orders-secure',async dispatch({operation,body}){
  if(operation==='preflight'&&exact(body,[]))return await admission.preflight()===true&&await currentOrders()===true;
  if(operation==='isCurrent'&&exact(body,['kid']))return body.kid===inbound.kid&&await currentOrders()===true;
  if(operation==='reserveInboundNonce'&&exact(body,['requestId','expiresAt','kid'])&&body.kid===inbound.kid&&await currentOrders()===true)return admission.consumeReplay({linkId:'hc-secure-orders',requestId:body.requestId,expiresAt:body.expiresAt});
  if(operation==='resolveLoginBucket'&&exact(body,['scope','kid'])&&body.kid===inbound.kid&&await currentOrders()===true)return admission.resolveLoginBucket(body.scope);
  throw fail();
 }});
 const verifyCaller=currentOrders;
 const preflight=async()=>{try{return await verifyCaller()===true&&await orders.call('preflight',{})===true}catch{return false}};
 return Object.freeze({
  async handle(req,res){if(await device.handle(req,res))return true;return control.handle(req,res)},
  preflight,verifyCaller,legacyIdentity:Object.freeze({reserveAndVerifyPin:(pin,scope,bucket)=>orders.call('authenticatePin',{pin,scope,bucket}),authorize:employeeId=>orders.call('authorize',{employeeId})}),
  close(){orders.close();device.close();control.close()}
 });
}
