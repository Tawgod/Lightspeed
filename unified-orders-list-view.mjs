// Staff list view for admitted, projected Unified Orders rows. No API or storage.
// The protected host owns source scope, authorization, refresh and invalidation.
const kinds = Object.freeze({SPECIAL_ORDER:'Special order',INDIVIDUAL_PREORDER:'Individual preorder',GENERAL_PREORDER:'General preorder',GW_PREORDER:'GW preorder',REVIEW:'Review required'});
const columns = ['Customer','Item','SKU','Type','Status','Requested','Allocated','Picked up','Remaining','Ready','Review'];
const text = v => typeof v === 'string';
const qty = v => v === null || (Number.isSafeInteger(v) && v >= 0);
const keyId = v => text(v) && /^[1-9][0-9]{0,18}$/.test(v);
const shown = v => v === null ? 'Unknown' : String(v);
const label = v => String(v).replaceAll('_',' ');
function checkedRows(rows){
 if(!Array.isArray(rows))throw Error('Admitted order rows required');
 const seen = new Set();
 return rows.map(r=>{
  if(!r || !['special-order','preorder-request'].includes(r.sourceType) || !keyId(r.sourceId) || r.key!==r.sourceType+':'+r.sourceId || seen.has(r.key) || !Object.hasOwn(kinds,r.kind) || !text(r.customerName) || !text(r.itemName) || !(r.sku===null||text(r.sku)) || !text(r.status) || typeof r.closed!=='boolean' || typeof r.historyReview!=='boolean' || ![r.requested,r.allocated,r.pickedUp,r.remaining,r.ready].every(qty) || !Number.isSafeInteger(r.requested) || r.requested<=0)throw Error('Order list requires reconciled source rows');
  if(r.sourceType==='special-order' ? !keyId(r.orderId)||r.campaignId!==null||!['SPECIAL_ORDER','INDIVIDUAL_PREORDER'].includes(r.kind)||r.allocated!==null||r.pickedUp!==null||r.ready!==null||r.remaining!==(r.closed?0:null) : r.orderId!==null||!keyId(r.campaignId)||!['GENERAL_PREORDER','GW_PREORDER','REVIEW'].includes(r.kind)||r.allocated===null||r.pickedUp===null||r.pickedUp>r.allocated||r.allocated>r.requested||r.remaining!==(r.closed?0:r.requested-r.pickedUp)||(r.ready!==null&&(r.closed||r.ready>r.allocated-r.pickedUp)))throw Error('Invalid order capacity or provenance');
  seen.add(r.key);
  // Copy only display fields. Do not retain provider payloads or contact information.
  const {key,kind,sourceType,sourceId,orderId,campaignId,customerName,itemName,sku,requested,allocated,pickedUp,remaining,ready,status,allocationStatus,closed,historyReview}=r;
  return Object.freeze({key,kind,sourceType,sourceId,orderId,campaignId,customerName,itemName,sku,requested,allocated,pickedUp,remaining,ready,status,allocationStatus,closed,historyReview});
 });
}
export function filterUnifiedOrderView(rows,{query='',kind='',status='',view='active',reviewOnly=false,sort='customerName',descending=false}={}){
 if(!['active','history','all'].includes(view)||!['customerName','itemName','sku','kind','status','requested','remaining','ready'].includes(sort)||typeof query!=='string'||typeof reviewOnly!=='boolean'||typeof descending!=='boolean')throw Error('Invalid list options');
 const terms=query.trim().toLocaleLowerCase('en-US').split(/\s+/).filter(Boolean);
 const matches=checkedRows(rows).filter(r=>{
  const hay=[r.customerName,r.itemName,r.sku,r.key,r.orderId,r.campaignId].filter(text).join(' ').toLocaleLowerCase('en-US');
  return (view==='all'||r.closed===(view==='history'))&&(!kind||r.kind===kind)&&(!status||r.status===status)&&(!reviewOnly||r.historyReview)&&terms.every(t=>hay.includes(t));
 });
 return matches.sort((a,b)=>{
  const x=a[sort],y=b[sort];
  if(x===null||y===null){if(x!==y)return x===null?1:-1;}
  const cmp=x===null?0:typeof x==='number'?x-y:String(x).localeCompare(String(y),'en-US',{sensitivity:'base'});
  return (descending?-cmp:cmp)||a.key.localeCompare(b.key,'en-US');
 });
}
export function mountUnifiedOrderList({root}={}){
 if(!root?.ownerDocument||typeof root.replaceChildren!=='function')throw Error('List root required');
 const d=root.ownerDocument, make=(tag,value)=>{const e=d.createElement(tag);if(value!==undefined)e.textContent=value;return e;};
 const section=make('section'),heading=make('h2','Unified Orders'),toolbar=make('div'),notice=make('p','Order data not available.'),table=make('table'),thead=make('thead'),header=make('tr'),body=make('tbody'),wrap=make('div');
 section.className='panel';toolbar.className='toolbar';notice.setAttribute('role','status');wrap.style.overflow='auto';
 for(const title of columns){const th=make('th',title);th.scope='col';header.append(th);}
 thead.append(header);table.append(thead,body);wrap.append(table);
 const add=(name,control)=>{const l=make('label',name+' ');l.append(control);toolbar.append(l);return control;};
 const options=(select,items)=>{select.replaceChildren();for(const [value,label] of items){const o=make('option',label);o.value=value;select.append(o);}return select;};
 const q=make('input');q.type='search';q.placeholder='Customer, item, SKU or order ID';add('Search',q);
 const view=add('Show',options(make('select'),[['active','Active'],['history','History'],['all','All']]));
 const kind=add('Type',options(make('select'),[['','All types'],...Object.entries(kinds)]));
 const status=add('Status',options(make('select'),[['','All statuses']]));
 const review=make('input');review.type='checkbox';add('Review only',review);
 const sort=add('Sort',options(make('select'),[['customerName','Customer'],['itemName','Item'],['sku','SKU'],['kind','Type'],['status','Status'],['requested','Requested'],['remaining','Remaining'],['ready','Ready']]));
 const desc=make('input');desc.type='checkbox';add('Descending',desc);
 section.append(heading,toolbar,notice,wrap);root.replaceChildren(section);
 let rows=[],available=false,disposed=false;
 const render=()=>{
  if(disposed)return;
  body.replaceChildren();
  if(!available)return;
  const filtered=filterUnifiedOrderView(rows,{query:q.value,view:view.value,kind:kind.value,status:status.value,reviewOnly:review.checked,sort:sort.value,descending:desc.checked});
  notice.textContent=filtered.length+' of '+rows.length+' order lines';
  for(const r of filtered){const tr=make('tr');for(const v of [r.customerName,r.itemName,r.sku===null?'—':r.sku,kinds[r.kind],label(r.status)+(r.allocationStatus?' / '+label(r.allocationStatus):''),shown(r.requested),shown(r.allocated),shown(r.pickedUp),shown(r.remaining),shown(r.ready),r.historyReview?'Review':'—'])tr.append(make('td',v));body.append(tr);}
 };
 q.addEventListener('input',render);for(const e of [view,kind,status,review,sort,desc])e.addEventListener('change',render);
 const clear=()=>{if(disposed)return;rows=[];available=false;q.value='';review.checked=false;options(status,[['','All statuses']]);body.replaceChildren();notice.textContent='Order data not available.';};
 return Object.freeze({replaceRows(next){if(disposed)return false;try{const validated=checkedRows(next);const previous=status.value;rows=validated;available=true;options(status,[['','All statuses'],...[...new Set(rows.map(r=>r.status))].sort().map(s=>[s,label(s)])]);if(rows.some(r=>r.status===previous))status.value=previous;render();return true;}catch{clear();notice.textContent='Order data requires reconciliation.';return false;}},clear,dispose(){if(disposed)return;clear();disposed=true;root.replaceChildren();}});
}
// Optional protected presentation seam. Use the host's existing admitted read
// and invalidation, not a browser-created identity or a new HTTP route.
export function mountAdmittedUnifiedOrderList({root,scopeRevision,read,onInvalidation}={}){
 if(!root?.ownerDocument||typeof scopeRevision!=='string'||!scopeRevision||typeof read!=='function'||typeof onInvalidation!=='function')throw Error('Admitted order list host required');
 const d=root.ownerDocument,refreshButton=d.createElement('button'),notice=d.createElement('p'),listRoot=d.createElement('div');
 refreshButton.type='button';refreshButton.textContent='Refresh orders';notice.setAttribute('role','status');root.replaceChildren(refreshButton,notice,listRoot);
 const list=mountUnifiedOrderList({root:listRoot});let generation=0,disposed=false;
 const dispose=()=>{if(disposed)return;disposed=true;generation++;list.dispose();root.replaceChildren();};
 const invalidate=()=>{dispose();onInvalidation();};
 const refresh=async()=>{
  if(disposed)return false;
  const current=++generation;list.clear();refreshButton.disabled=true;notice.textContent='Loading admitted orders…';
  let result;try{result=await read();}catch{result=null;}
  if(disposed)return false;
  // Any lease denial or changed revision invalidates even a superseded read.
  if(result?.status===401||(result?.status===200&&result.body?.revision!==scopeRevision)){invalidate();return false;}
  if(current!==generation)return false;
  refreshButton.disabled=false;
  const b=result?.body;
  if(result?.status!==200||b?.coverage!=='COMPLETE'||typeof b.observedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(b.observedAt)||!Number.isFinite(Date.parse(b.observedAt))||!Array.isArray(b.value)){notice.textContent='Complete current order data is unavailable.';return false;}
  const accepted=list.replaceRows(b.value);notice.textContent=accepted?'Current admitted order list.':'Order identities require reconciliation.';return accepted;
 };
 refreshButton.addEventListener('click',()=>{void refresh();});
 return Object.freeze({refresh,dispose});
}
