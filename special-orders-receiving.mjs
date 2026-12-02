// Feature-only receiving display. Host supplies approved shared dispatch; no
// transport, storage, authorization, allocation, physical receipt or payment.
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const utc=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const clone=v=>JSON.parse(JSON.stringify(v));
const statusText={401:'Session expired',403:'Access denied',400:'Invalid request',502:'Invalid shared response',503:'Shared service unavailable'};
export function createReceivingReview({dispatch,scopeRevision}={}){
  if(typeof dispatch!=='function'||typeof scopeRevision!=='string'||!scopeRevision)throw Error('Shared receiving dispatch and revision required');
  let epoch=0,disposed=false,state={poId:null,detail:null,deliveries:null,loading:false,expired:false};
  const snapshot=()=>clone(state);
  function clear(){epoch++;state={poId:null,detail:null,deliveries:null,loading:false,expired:state.expired};}
  async function read(operation,poId){
    try{
      const r=await dispatch({operation,method:'GET',input:{id:poId}});
      if(r?.status!==200)return {status:r?.status===401?'EXPIRED':'ERROR',message:statusText[r?.status]||'Shared read failed'};
      const b=r.body,v=b?.value;
      if(b?.revision!==scopeRevision||!utc(b.observedAt)||!['COMPLETE','INCOMPLETE'].includes(b.coverage)||v?.poId!==poId||v.allocationEligible!==false||typeof v.sourceRevision!=='string'||!v.sourceRevision||!utc(v.observedAt)||!Array.isArray(operation==='poReceipt'?v.lines:v.deliveries))return {status:'ERROR',message:'Invalid shared response'};
      return {status:'READY',coverage:b.coverage,revision:v.sourceRevision,observedAt:v.observedAt,value:clone(v)};
    }catch{return {status:'ERROR',message:'Shared read failed'};}
  }
  async function load(poId){
    if(disposed||state.expired)throw Error('Sign in again before loading receiving information.');
    clear();if(!id(poId))throw Error('Enter an exact purchase order ID.');
    const token=epoch;state.poId=poId;state.loading=true;
    const [detail,deliveries]=await Promise.all([read('poReceipt',poId),read('poDeliveries',poId)]);
    if(disposed||token!==epoch)return {status:'STALE'};
    if([detail,deliveries].some(x=>x.status==='EXPIRED')){clear();state.expired=true;return {status:'EXPIRED'};}
    state={poId,detail,deliveries,loading:false,expired:false};return {status:'READY',state:snapshot()};
  }
  return Object.freeze({load,clear,snapshot,dispose(){disposed=true;clear();}});
}

// Mount only inside the host-selected receiving section, never alongside the
// legacy client. DOM text only; both source representations remain separate.
export function mountReceivingReview({root,dispatch,scopeRevision}={}){
  const model=createReceivingReview({dispatch,scopeRevision});
  const names=['receivingPoId','receivingLoad','receivingClear','receivingNotice','receivingDetail','receivingDeliveries'];
  const el=Object.fromEntries(names.map(n=>[n,root?.querySelector('#'+n)]));
  if(!root?.ownerDocument||names.some(n=>!el[n]))throw Error('Receiving panel contract unavailable');
  const doc=root.ownerDocument;let disposed=false,sequence=0;
  const make=(tag,value)=>{const n=doc.createElement(tag);if(value!==undefined)n.textContent=String(value);return n;};
  function table(headers,rows){const t=make('table'),head=make('thead'),h=make('tr'),body=make('tbody');for(const label of headers)h.append(make('th',label));head.append(h);for(const row of rows){const tr=make('tr');for(const v of row)tr.append(make('td',v??'—'));body.append(tr);}t.append(head,body);return t;}
  const qty=line=>line.receivedState==='UNKNOWN'?'Unknown':line.received??'Unknown';
  function render(box,result,delivery){
    box.replaceChildren();if(!result)return;
    if(result.status!=='READY'){box.append(make('p',result.message));return;}
    box.append(make('p',result.coverage+' coverage · source '+result.revision+' · observed '+result.observedAt));
    const v=result.value;
    if(delivery){
      for(const d of v.deliveries){box.append(make('h4','Delivery '+d.deliveryId+' · Outlet '+d.outletId));box.append(table(['Delivery line','PO line','Product','Variant','Received','Unit','Evidence'],d.lines.map(l=>[l.deliveryLineId,l.poLineId,l.productId,l.variantId,qty(l),l.unit,l.receivedState])));}
      if(!v.deliveries.length)box.append(make('p','No delivery records returned.'));
    }else{
      box.append(make('p','PO '+v.poId+' · '+v.status+' · Supplier '+v.supplierId+' · Outlet '+v.outletId));
      box.append(table(['PO line','Product','Variant','Ordered','Received','Unit','Evidence'],v.lines.map(l=>[l.lineId,l.productId,l.variantId,l.ordered??'Unknown',qty(l),l.unit,l.receivedState])));
      if(!v.lines.length)box.append(make('p','No PO lines returned.'));
    }
  }
  function clear(){sequence++;model.clear();el.receivingPoId.value='';el.receivingDetail.replaceChildren();el.receivingDeliveries.replaceChildren();el.receivingNotice.textContent='Enter a purchase order ID. Display only; allocation unavailable.';}
  async function load(){
    if(disposed)return;const token=++sequence;el.receivingDetail.replaceChildren();el.receivingDeliveries.replaceChildren();el.receivingNotice.textContent='Loading separate PO and delivery reads…';
    try{const result=await model.load(el.receivingPoId.value.trim());if(disposed||token!==sequence||result.status==='STALE')return;
      if(result.status==='EXPIRED'){clear();el.receivingNotice.textContent='Session expired. Sign in again.';el.receivingLoad.disabled=true;el.receivingPoId.disabled=true;return;}
      render(el.receivingDetail,result.state.detail,false);render(el.receivingDeliveries,result.state.deliveries,true);el.receivingNotice.textContent='Display only. PO totals and deliveries are separate; do not add them. Allocation unavailable.';
    }catch(e){if(!disposed&&token===sequence)el.receivingNotice.textContent=e.message;}
  }
  const key=e=>{if(e.key==='Enter'){e.preventDefault();return load();}};
  el.receivingLoad.addEventListener('click',load);el.receivingClear.addEventListener('click',clear);el.receivingPoId.addEventListener('keydown',key);
  clear();root.hidden=false;
  return Object.freeze({clear,dispose(){if(disposed)return;clear();disposed=true;model.dispose();el.receivingLoad.removeEventListener('click',load);el.receivingClear.removeEventListener('click',clear);el.receivingPoId.removeEventListener('keydown',key);root.hidden=true;}});
}
