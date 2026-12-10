// PM native invoice field review. Host independently admits Scanner snapshot and
// supported destinations. This stages proposals, never dispatches vendor writes.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const money=x=>typeof x==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(x);
const kinds=new Set(['CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const simple=new Set(['name','sku','retail','description','supplierCode','supplierPrice']);
const clone=x=>JSON.parse(JSON.stringify(x));
const fail=x=>{throw Error(x)};
export function createInvoiceFieldReview({prefill,context,destinations=[]}={}){
 const keys=['draftId','draftRevision','lineId','supplierId','outletId','poId','productId','variantId'];
 if(!prefill||prefill.version!=='hc.invoice-product-prefill/1'||prefill.reconciliationVersion!=='hc.invoice-po-review/1'||prefill.writeAuthority!==false||!context||!keys.every(k=>Object.hasOwn(context,k)&&prefill[k]===context[k])||!keys.slice(0,5).every(k=>id(context[k]))||!(context.poId===null||id(context.poId))||!(context.productId===null&&context.variantId===null||id(context.productId)&&(context.variantId===null||id(context.variantId)))||prefill.currency!=='USD')fail('INVOICE_CONTEXT_MISMATCH');
 const scope=clone(Object.fromEntries(keys.map(k=>[k,context[k]]))),extra=prefill.additionalSourceFields??[];
 if(!Array.isArray(extra)||extra.length>128||!Array.isArray(destinations)||destinations.length>128)fail('INVOICE_FIELD_LIMIT');
 const targets=new Map(),rows=new Map(),choices=new Map();let rowNumber=null,total=0,manual=0,closed=false;
 const check=()=>{if(closed)fail('INVOICE_REVIEW_CLOSED')};
 for(const d of destinations){
  if(!d||!id(d.id)||targets.has(d.id)||!literal(d.label)||!['FIELD','IDENTIFIER','CUSTOM_FIELD'].includes(d.kind)||d.kind==='FIELD'&&!simple.has(d.field)||d.kind==='IDENTIFIER'&&!kinds.has(d.identifierKind)||d.kind==='CUSTOM_FIELD'&&(!id(d.definitionId)||d.valueType!=='text'))fail('UNSUPPORTED_DESTINATION');
  targets.set(d.id,clone(d));
 }
 const append=(key,row)=>{if(rows.size>=128||typeof row.label!=='string'||typeof row.value!=='string'||row.label.length>8192||row.value.length>8192||total+row.label.length+row.value.length>2000000)fail('INVOICE_FIELD_LIMIT');total+=row.label.length+row.value.length;rows.set(key,row);choices.set(key,{action:'UNRESOLVED'});};
 for(const x of extra){
  if(!x||x.sourceKind!=='INVOICE'||x.lineId!==scope.lineId||!id(x.evidenceId)||x.disposition!=='UNRESOLVED'||!Number.isSafeInteger(x.sourceRow)||x.sourceRow<2||!Number.isInteger(x.columnIndex)||x.columnIndex<0||x.columnIndex>=128||rowNumber!==null&&rowNumber!==x.sourceRow||rows.has('column-'+x.columnIndex))fail('INVOICE_FIELD_SCOPE');
  rowNumber=x.sourceRow;append('column-'+x.columnIndex,{sourceKind:'INVOICE',lineId:x.lineId,evidenceId:x.evidenceId,sourceRow:x.sourceRow,columnIndex:x.columnIndex,label:x.label,value:x.value});
 }
 function addManual(label,value){check();if(!literal(label))fail('INVALID_MANUAL_FIELD');const key='manual-'+(++manual);append(key,{sourceKind:'MANUAL',lineId:scope.lineId,label,value});return key;}
 function set(key,action,destinationId){
  check();if(!rows.has(key)||!['UNRESOLVED','INVOICE_ONLY','DISCARD','MAP'].includes(action))fail('INVALID_DISPOSITION');
  if(action==='MAP'){
   const d=targets.get(destinationId),v=rows.get(key).value;
   if(!d)fail('UNSUPPORTED_DESTINATION');
   if(d.kind==='IDENTIFIER'&&!literal(v)||d.kind==='FIELD'&&(['retail','supplierPrice'].includes(d.field)?!money(v):d.field==='description'?!(v.length>0&&v.length<=2000&&v.trim()===v&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)):!literal(v))||d.kind==='CUSTOM_FIELD'&&(!v.length||v.includes('\0')))fail('INVALID_MAPPED_VALUE');
   choices.set(key,{action,destinationId});
  }else{if(destinationId!==undefined)fail('INVALID_DISPOSITION');choices.set(key,{action});}
 }
 function list(){check();return [...rows].map(([key,row])=>({key,...clone(row),...clone(choices.get(key))}));}
 function review(){
  check();const dispositions=list(),seen=new Set(),proposals=[];
  if(dispositions.some(x=>x.action==='UNRESOLVED'))fail('REVIEW_ALL_FIELDS');
  for(const x of dispositions.filter(x=>x.action==='MAP')){
   const d=targets.get(x.destinationId);
   const k=d.kind==='IDENTIFIER'?JSON.stringify([d.kind,d.identifierKind,x.value]):JSON.stringify([d.kind,d.field??d.definitionId]);
   if(seen.has(k))fail('DUPLICATE_DESTINATION');seen.add(k);
   proposals.push({sourceKey:x.key,destination:clone(d),value:x.value});
  }
  return {version:'hc.pm.invoice-field-review/1',...clone(scope),dispositions,proposals,writeAuthority:false};
 }
 return Object.freeze({list,addManual,set,review,destinations:()=>{check();return clone([...targets.values()])},dispose(){closed=true;rows.clear();choices.clear();targets.clear()}});
}
// Embed in existing PM review/editor. onReview stages only; host verifies
// current identity, field support, reference scope and conflicts with originals.
export function mountInvoiceFieldReview({root,model,isCurrent,onReview}={}){
 if(!root||!model||typeof isCurrent!=='function'||typeof onReview!=='function')fail('REVIEW_HOST_REQUIRED');
 const doc=root.ownerDocument;let closed=false;
 const put=(parent,tag,t)=>{const n=doc.createElement(tag);n.textContent=t;parent.append(n);return n};
 const section=put(root,'section','');put(section,'h3','Additional invoice fields');const table=put(section,'div',''),status=put(section,'p','');status.setAttribute('role','status');
 const current=()=>!closed&&isCurrent()===true;
 const btn=(parent,t)=>{const b=put(parent,'button',t);b.type='button';return b};
 function render(){
  table.replaceChildren();
  for(const x of model.list()){
   const row=put(table,'div','');row.className='detail-row';put(row,'span',x.label||'(unlabeled column)');put(row,'span',x.value||'(empty value)');
   const select=put(row,'select','');select.setAttribute('aria-label','Disposition for '+(x.label||x.key)+' '+x.key);
   for(const [v,t] of [['UNRESOLVED','Choose action'],['INVOICE_ONLY','Invoice only'],['DISCARD','Discard from product'],...model.destinations().map(d=>['MAP:'+d.id,d.label])]){const o=put(select,'option',t);o.value=v;}
   select.value=x.action==='MAP'?'MAP:'+x.destinationId:x.action;
   select.onchange=()=>{if(!current())return;try{const v=select.value;model.set(x.key,v.startsWith('MAP:')?'MAP':v,v.startsWith('MAP:')?v.slice(4):undefined);status.textContent=''}catch(e){status.textContent=e.message;render()}};
  }
 }
 const label=put(section,'input',''),value=put(section,'input','');label.setAttribute('aria-label','Additional field label');value.setAttribute('aria-label','Additional field value');
 btn(section,'Add field').onclick=()=>{if(!current())return;try{model.addManual(label.value,value.value);label.value=value.value='';render()}catch(e){status.textContent=e.message}};
 btn(section,'Review mappings').onclick=()=>{if(!current())return;try{const r=model.review();if(current())onReview(r);status.textContent='Reviewed proposals only. Confirm changes in the product editor.'}catch(e){status.textContent=e.message}};
 render();
 return Object.freeze({dispose(){closed=true;model.dispose();section.remove()}});
}
