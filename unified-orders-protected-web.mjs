// Shared Web protected mount proposal: existing controllers, not a new shell/API/login.
import {mountSpecialOrdersAlpha} from './special-orders-alpha-ui.mjs';
import {mountReceivingReview} from './special-orders-receiving.mjs';
import {section} from './unified-orders-web-build.mjs';
const operations=Object.freeze({
 orders:Object.freeze(['customerSearch','productLookup','productSearch','productSelection','productDetail']),
 receiving:Object.freeze(['poReceipt','poDeliveries'])
});
const validRoute=r=>typeof r==='string'&&Object.hasOwn(operations,r);
// Server-side build from reviewed existing HTML only. Never pass customer/provider HTML.
export function buildProtectedOrdersBody({route,sourceHtml}={}){
 if(!validRoute(route)||typeof sourceHtml!=='string')throw Error('Unknown owner route');
 const markup=section(sourceHtml,route==='orders'?'specialOrderEntry':'specialOrderReceivingReview');
 if(/<(?:script|iframe|link|form)\b|\son[a-z]+\s*=|\b(?:src|href)\s*=/i.test(markup))throw Error('Unexpected external or active content');
 // No legacy scripts, no fictional rows, no global header/navigation.
 return '<div data-hc-orders-body="'+route+'"><p data-hc-orders-notice role="status">Awaiting shared session.</p>'+markup+'</div>';
}
// The host must render the body under its approved protected route and inject
// its existing authenticated dispatcher and a session-lease invalidation hook.
// Neither caller-supplied credentials nor a browser authorization flag is accepted.
export function mountProtectedOrdersBody({root,route,scopeRevision,dispatch,subscribeInvalidation}={}){
 if(!validRoute(route)||!root||typeof root.querySelector!=='function'||typeof root.replaceChildren!=='function'||typeof scopeRevision!=='string'||!scopeRevision||typeof dispatch!=='function'||typeof subscribeInvalidation!=='function')throw Error('Approved protected host adapters required');
 const notice=root.querySelector('[data-hc-orders-notice]'),body=root.querySelector(route==='orders'?'#specialOrderEntry':'#specialOrderReceivingReview');
 if(!notice||!body)throw Error('Protected body contract missing');
 let disposed=false,controller,unsubscribe;
 const dispose=()=>{
  if(disposed)return;
  disposed=true;
  try{controller?.dispose();}finally{root.replaceChildren();if(typeof unsubscribe==='function')unsubscribe();}
 };
 const read=async request=>{
  if(disposed)return {status:401};
  if(request?.method!=='GET'||!operations[route].includes(request.operation))return {status:404};
  let result;
  try{result=await dispatch(request);}catch{return disposed?{status:401}:{status:503};}
  if(disposed)return {status:401};
  if(result?.status===401){dispose();return {status:401};}
  if(result?.status===200&&result.body?.revision!==scopeRevision){dispose();return {status:401};}
  return result;
 };
 try{
  unsubscribe=subscribeInvalidation(dispose);
  if(typeof unsubscribe!=='function')throw Error('Host lease subscription required');
  if(disposed){unsubscribe();return Object.freeze({dispose});}
  if(route==='orders'){
   for(const id of ['newCustomerPanel','customerModal','createProductPanel','productMatchModal']){const el=body.querySelector('#'+id);if(el)el.hidden=true;}
   controller=mountSpecialOrdersAlpha({root:body,dispatch:read,scopeRevision,allowIndividualPreorderDraft:true,notify:s=>{if(!disposed)notice.textContent=s}});
  }else{
   controller=mountReceivingReview({root:body,dispatch:read,scopeRevision});
   notice.textContent='Protected receipt review. Allocation is not commissioned.';
  }
  return Object.freeze({dispose});
 }catch(error){dispose();throw error;}
}
