// Progressive protected presentation only. Web must have already admitted the
// route; these callbacks are not Security grants. No endpoints or auth fallback.
const ops=Object.freeze({intake:Object.freeze(['customerSearch','productLookup','productSearch','productSelection','productDetail']),campaignCatalog:Object.freeze(['productSearch','productSelection']),receiving:Object.freeze(['poReceipt','poDeliveries'])});
const routes=Object.freeze({orders:['ordersList','intake'],preorders:['campaignCatalog'],'gw-preorders':[],receiving:['receiving']});
const fn=x=>typeof x==='function';
export async function connectOrdersApplication({root,route,scopeRevision,checkCurrent,subscribeInvalidation,ports={},controllers={}}={}){
 if(!root?.querySelector||!root?.querySelectorAll||!fn(root.replaceChildren)||!Object.hasOwn(routes,route)||typeof scopeRevision!=='string'||!scopeRevision||!fn(checkCurrent)||!fn(subscribeInvalidation)||!ports||Object.keys(ports).some(k=>!routes[route].includes(k)||!fn(ports[k]))||Object.keys(ports).some(k=>!fn(controllers[k])))throw TypeError('Admitted Orders host and compatible capability ports required');
 let disposed=false,unsubscribe;const mounts=[],listeners=[],withdrawals=new Set();
 const dispose=()=>{
  if(disposed)return;disposed=true;
  for(const [node,type,handler] of listeners)try{node.removeEventListener(type,handler)}catch{}
  for(const fn of [...withdrawals])try{fn()}catch{}
  withdrawals.clear();
  for(const mount of mounts.reverse())try{mount.dispose()}catch{}
  root.replaceChildren();if(fn(unsubscribe))unsubscribe();
 };
 const active=async()=>{if(disposed)return false;try{if(await checkCurrent()===true&&!disposed)return true}catch{}dispose();return false};
 const accept=async(call)=>{
  if(!await active())return {status:401};
  let r;try{r=await call()}catch{r={status:503}}
  if(disposed)return {status:401};
  if(r?.status===401||r?.status===403||r?.status===200&&r.body?.revision!==scopeRevision){dispose();return {status:401};}
  return await active()?r:{status:401};
 };
 const dispatch=(key,request)=>request?.method==='GET'&&ops[key].includes(request.operation)?accept(()=>ports[key](request)):Promise.resolve({status:404});
 const panel=id=>{const n=root.querySelector('#'+id);if(!n)throw Error('Orders panel missing');return n};
 const attach=(key,options)=>{
  if(disposed)return;
  const m=controllers[key](options);
  if(!fn(m?.dispose))throw Error('Existing controller disposal required');
  if(disposed){m.dispose();return;}
  mounts.push(m);return m;
 };
 try{
  unsubscribe=subscribeInvalidation(dispose);
  if(!fn(unsubscribe))throw Error('Shared session withdrawal subscription required');
  if(disposed){unsubscribe();return Object.freeze({dispose})}
  if(!await active())return Object.freeze({dispose});
  // Public shell script is not loaded into this protected host. Navigation
  // remains local and the owner controllers exclusively own connected inputs.
  for(const b of root.querySelectorAll('[data-tab]')){
   const handler=()=>{if(disposed)return;for(const p of root.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==b.dataset.tab;for(const tab of root.querySelectorAll('[data-tab]'))tab.setAttribute('aria-pressed',String(tab===b));};
   b.addEventListener('click',handler);listeners.push([b,'click',handler]);
  }
  const connected=new Set();
  if(ports.ordersList){
   const p=panel('orderList');connected.add(p);
   const m=attach('ordersList',{root:p,scopeRevision,read:()=>accept(ports.ordersList),onInvalidation:dispose});
   if(m){if(!fn(m.refresh))throw Error('Existing list refresh required');void Promise.resolve(m.refresh()).catch(()=>{});}
  }
  if(ports.intake&&!disposed){
   const p=panel('specialOrderEntry');connected.add(p);
   // Existing controller owns visibility via display, not shell hidden attribute.
   const profile=p.querySelector('#customerProfile');if(!profile)throw Error('Customer profile control missing');profile.hidden=false;profile.style.display='none';
   attach('intake',{root:p,scopeRevision,dispatch:r=>dispatch('intake',r),allowIndividualPreorderDraft:true,notify:s=>{if(!disposed){const n=p.querySelector('[data-local-status]');if(n)n.textContent=s;}}});
  }
  if(ports.campaignCatalog&&!disposed){
   const p=panel('campaignEditor');connected.add(p);
   // Shared root owns the one withdrawal listener; child teardown is explicit.
   attach('campaignCatalog',{root:p,scopeRevision,dispatch:r=>dispatch('campaignCatalog',r),subscribeInvalidation:fn=>{if(typeof fn!=='function')throw TypeError('Withdrawal listener required');if(disposed){fn();return ()=>{}}withdrawals.add(fn);return ()=>withdrawals.delete(fn)}});
  }
  if(ports.receiving&&!disposed){
   const p=panel('specialOrderReceivingReview');connected.add(p);
   const load=p.querySelector('#receivingLoad');if(!load)throw Error('Receiving control missing');load.disabled=false;
   attach('receiving',{root:p,scopeRevision,dispatch:r=>dispatch('receiving',r)});
  }
  // Disconnected panels retain safe local filters and reset behavior without
  // activating any unapproved action. Avoid double binding connected controllers.
  for(const b of root.querySelectorAll('[data-clear]')){
   const p=panel(b.dataset.clear);if(connected.has(p))continue;
   const handler=()=>{if(disposed)return;for(const e of p.querySelectorAll('input,textarea,select')){if(e.disabled)continue;if(e.type==='checkbox'||e.type==='radio')e.checked=e.defaultChecked;else if(e.tagName==='SELECT')e.selectedIndex=0;else e.value=e.defaultValue;}};
   b.addEventListener('click',handler);listeners.push([b,'click',handler]);
  }
  if(!await active())return Object.freeze({dispose});
  return Object.freeze({dispose});
 }catch(e){dispose();throw e;}
}
