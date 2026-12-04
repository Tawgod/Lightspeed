// Existing HC Secure owner: two narrow auxiliary endpoints and existing Orders
// combined client. No reverse proxy or separate replay database.
import {createHcPinLinkClient,createHcPinLinkMount,readHcPinLink} from './hcPinLinkProfiles.mjs';
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fail=()=>Error('PIN_AUTHORITY_UNAVAILABLE');
export function createHcSecurePinLinks({environment,admission}={}){
 if(!['verifyLink','consumeReplay','readEnrollment','resolveLoginBucket','preflight'].every(k=>typeof admission?.[k]==='function'))throw fail();
 const orders=createHcPinLinkClient({environment,linkId:'hc-secure-orders'});
 const inbound=readHcPinLink(environment,'hc-secure-orders');
 const currentOrders=()=>admission.verifyLink('hc-secure-orders',inbound.kid);
 const common={environment,verifyLink:admission.verifyLink,consumeReplay:admission.consumeReplay};
 const device=createHcPinLinkMount({...common,linkId:'hc-timcorp-secure',async dispatch({operation,body}){
  if(operation==='preflight'&&exact(body,[]))return admission.preflight();
  if(operation==='readEnrollment'&&exact(body,['fingerprint']))return admission.readEnrollment(body.fingerprint);
  throw fail();
 }});
 const control=createHcPinLinkMount({...common,linkId:'hc-orders-secure',async dispatch({operation,body}){
  if(operation==='preflight'&&exact(body,[]))return await admission.preflight()===true&&await currentOrders()===true;
  if(operation==='isCurrent'&&exact(body,[]))return currentOrders();
  if(operation==='reserveInboundNonce'&&exact(body,['requestId','expiresAt'])&&await currentOrders()===true)return admission.consumeReplay({linkId:'hc-secure-orders',...body});
  if(operation==='resolveLoginBucket'&&exact(body,['scope'])&&await currentOrders()===true)return admission.resolveLoginBucket(body.scope);
  throw fail();
 }});
 const verifyCaller=async()=>{try{return await currentOrders()===true&&await orders.call('preflight',{})===true}catch{return false}};
 return Object.freeze({
  async handle(req,res){if(await device.handle(req,res))return true;return control.handle(req,res)},
  verifyCaller,legacyIdentity:Object.freeze({reserveAndVerifyPin:(pin,scope,bucket)=>orders.call('authenticatePin',{pin,scope,bucket}),authorize:employeeId=>orders.call('authorize',{employeeId})}),
  close(){orders.close();device.close();control.close()}
 });
}
