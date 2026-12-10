import {createOrdersEntryFlow} from './orders-entry-flow.mjs';

// Host supplies the existing shared session and authoritative Orders ports.
// Unresolved receipts must be checked server-side before a new review.
export function mountCompactOrderSave({root,dispatch,newRequestId,subscribeInvalidation,getDraft,clearDraft,assertNoUnresolved}={}){
 if(!root||![dispatch,newRequestId,subscribeInvalidation,getDraft,clearDraft,assertNoUnresolved].every(x=>typeof x==='function'))throw TypeError('Authorized Orders ports required');
 const save=root.querySelector('#alphaSaveOrder');if(!save)throw Error('Orders save control missing');
 const d=root.ownerDocument,review=d.createElement('button'),check=d.createElement('button'),status=d.createElement('p'),summary=d.createElement('pre');
 review.type=check.type='button';review.textContent='Review order';check.textContent='Check save status';status.setAttribute('role','status');summary.style.whiteSpace='pre-wrap';
 save.before(review);save.after(check,status,summary);save.textContent='Save reviewed order';
 let closed=false,disposed=false,busy=false,handled=null,cleanupFailed=false;
 function render(s){
  if(closed)return;
  const pending=['STAGING','SAVING','INSPECTING'].includes(s.phase)||busy;
  review.disabled=pending||s.phase==='UNCONFIRMED'||cleanupFailed;save.disabled=pending||s.phase!=='REVIEWED';check.disabled=pending||s.phase!=='UNCONFIRMED';
  summary.textContent=s.summary??'';
  const messages={IDLE:'Review the order before saving.',STAGING:'Preparing order review…',REVIEWED:'Review the order, then save.',SAVING:'Saving order…',INSPECTING:'Checking the original request…',UNCONFIRMED:'Save not confirmed. Check the original request before trying again. Reference: '+(s.requestId??''),REVIEW_UNAVAILABLE:'Review unavailable. No order save was requested.',VERIFIED:'Order saved and verified.',CLOSED:'Access ended.'};
  status.textContent=messages[s.phase]??'';
  if(s.phase==='VERIFIED'&&handled!==s.requestId){handled=s.requestId;try{clearDraft()}catch{cleanupFailed=true;review.disabled=true;status.textContent='Order saved, but the draft could not be cleared. Reload the order list before starting another order.';return}const id=s.receipt?.id??s.receipt?.orderId;if(typeof id==='string'&&/^[1-9][0-9]{0,18}$/.test(id))status.textContent+=' Order '+id+'.'}
 }
 let flow;
 const unsubscribe=subscribeInvalidation(()=>{closed=true;flow?.dispose();save.disabled=true;review.disabled=true;check.disabled=true;summary.textContent='';status.textContent='Sign in to continue.'});
 if(typeof unsubscribe!=='function')throw Error('Shared invalidation hook required');
 flow=createOrdersEntryFlow({dispatch,newRequestId,subscribeInvalidation:()=>()=>{},onChange:render});
 const action=async fn=>{if(closed||busy||cleanupFailed)return;try{await fn()}catch(e){if(!closed)status.textContent=e?.message||'Order request unavailable.'}};
 review.onclick=()=>void action(async()=>{busy=true;render(flow.state());try{if(await assertNoUnresolved()!==true)throw Error('Resolve the previous order save before reviewing another.');if(closed)return;}finally{busy=false;if(!closed)render(flow.state())}await flow.review('orderCreate',getDraft())});
 save.onclick=()=>void action(()=>flow.save(getDraft()));
 check.onclick=()=>void action(()=>flow.inspect());
 render(flow.state());
 return Object.freeze({dispose(){if(disposed)return;disposed=true;closed=true;flow.dispose();unsubscribe();save.disabled=true;review.remove();check.remove();status.remove();summary.remove();}});
}
