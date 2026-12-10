// PAM v0.8-inspired review enhancement for the existing mounted PM grid.
// Retains existing consumer, selected-item editor, writer, layout controls and labels.
// No independent auth, provider, saved product store or browser write loop.
export function pmReviewValue(row,field){
 if(field==='retail')return row.retail?.currency==='USD'&&row.retail?.basis==='price_excluding_tax'?row.retail.amount:undefined;
 if(field==='supplierCode'||field==='supplierCost'||field==='supplierId'){
  const s=row.supplierLinks;if(!Array.isArray(s)||s.length!==1)return undefined;
  return field==='supplierCode'?s[0].supplierCode:field==='supplierId'?s[0].supplierId:s[0].cost?.currency==='USD'&&s[0].cost?.basis==='supplier_price'?s[0].cost.amount:undefined;
 }
 if(field==='upc')return Array.isArray(row.identifiers)?row.identifiers.filter(c=>c.kind==='UPC').map(c=>c.value):undefined;
 if(field==='issues'){
  const issues=[];if(Array.isArray(row.identifiers)&&!row.identifiers.some(c=>c.kind==='UPC'))issues.push('Missing UPC');
  const c=pmReviewValue(row,'supplierCost');if(c!==undefined&&/^0(?:\.0+)?$/.test(c))issues.push('Zero supplier cost');
  if(typeof row.description==='string'&&row.description.length<20)issues.push('Short description');
  return issues.length?issues:undefined;
 }
 return Object.hasOwn(row,field)?row[field]:undefined;
}
export function pmReviewFilter(row,rules,combine='AND',readValue=pmReviewValue){
 if(!Array.isArray(rules)||rules.length>20||!['AND','OR'].includes(combine))throw Error('Invalid filter group');
 const allowed=new Set(['name','sku','upc','description','brandId','categoryId','supplierId','supplierCode','supplierCost','retail','active','tagIds','issues','productId']);
 const number=x=>typeof x==='string'&&/^(0|[1-9]\d{0,11})(\.\d{1,6})?$/.test(x);
 const scaled=x=>{const [a,b='']=x.split('.');return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'))};
 const states=rules.map(r=>{
  if(!allowed.has(r.field)||!['contains','notContains','equals','notEquals','startsWith','endsWith','empty','notEmpty','gt','lt'].includes(r.op)||typeof r.value!=='string'||r.value.length>256)throw Error('Invalid filter condition');
  const v=readValue(row,r.field);if(v===undefined)return null;
  const list=Array.isArray(v)?v:v===null?[]:[v];const empty=!list.length||list.every(x=>x==='');
  if(r.op==='empty'||r.op==='notEmpty')return r.op==='empty'?empty:!empty;
  if(r.op==='gt'||r.op==='lt'){if(!['retail','supplierCost'].includes(r.field)||!number(r.value))throw Error('Use a valid monetary filter');if(!number(v))return null;return r.op==='gt'?scaled(v)>scaled(r.value):scaled(v)<scaled(r.value)}
  if(!r.value)return null;
  // Identifier equality and prefix matching preserve literal case and zeroes.
  const exact=['sku','upc','supplierCode','supplierId','brandId','categoryId','productId','tagIds'].includes(r.field);
  const norm=x=>exact?String(x):String(x).toLowerCase(),needle=norm(r.value);
  const hits=list.some(x=>{const a=norm(x);if(['equals','notEquals'].includes(r.op)){if(['retail','supplierCost'].includes(r.field)&&number(String(x))&&number(r.value))return scaled(String(x))===scaled(r.value);return a===needle}return r.op==='startsWith'?a.startsWith(needle):r.op==='endsWith'?a.endsWith(needle):a.includes(needle)});
  return ['notContains','notEquals'].includes(r.op)?!hits:hits;
 });
 if(!states.length)return true;
 return combine==='AND'?(states.includes(false)?false:states.includes(null)?null:true):(states.includes(true)?true:states.includes(null)?null:false);
}
export function pmPlanBulk({rows,field,action,value,find='',supplierId,validateIntent,readValue=pmReviewValue}={}){
 if(!Array.isArray(rows)||!rows.length||rows.length>20||typeof validateIntent!=='function'||!['name','sku','description','retail','brandId','categoryId','supplierCode','supplierCost'].includes(field)||!['set','prefix','suffix','replace'].includes(action)||typeof value!=='string'||value.length>2000)throw Error('Select 1–20 exact products and a supported action');
 if(action!=='set'&&!['name','sku','description','supplierCode'].includes(field))throw Error('Text operations require a text field');
 if(action!=='set'&&!value&&action!=='replace'||action==='replace'&&(!find||find.length>256))throw Error('Enter the rule text');
 const seen=new Set(),items=[];
 for(const d of rows){
  const key=JSON.stringify([d.productId,d.variantId]);if(seen.has(key))throw Error('Duplicate target');seen.add(key);
  let before=readValue(d,field),s;
  if(['supplierCode','supplierCost'].includes(field)){const l=d.supplierLinks?.filter(x=>x.supplierId===supplierId);if(l?.length===1){s=l[0];before=field==='supplierCode'?s.supplierCode:s.cost?.amount}else before=undefined;}
  const item={productId:d.productId,variantId:d.variantId,name:d.name,before:before??null,field};
  if(before===undefined||before===null&&action!=='set'){items.push({...item,state:'UNAVAILABLE',reason:'Exact original unavailable'});continue}
  const next=action==='prefix'?(before.startsWith(value)?before:value+before):action==='suffix'?(before.endsWith(value)?before:before+value):action==='replace'?before.split(find).join(value):value;
  if(next===before){items.push({...item,after:next,state:'UNCHANGED'});continue}
  try{
   const actualField=s?'supplier':field;
   const after=s?{code:field==='supplierCode'?next:s.supplierCode??null,price:field==='supplierCost'?next:s.cost?.amount??null}:next;
   const intent=validateIntent(d,actualField,after,supplierId);
   items.push({...item,after:next,state:'PROPOSED',intent});
  }catch(e){items.push({...item,after:next,state:e.message==='Value unchanged.'?'UNCHANGED':'BLOCKED',reason:e.message})}
 }
 // Multiple identical new SKUs within this selection cannot be submitted.
 if(field==='sku'){const proposed=items.filter(x=>x.state==='PROPOSED');for(const x of proposed)if(items.some(y=>y!==x&&(y.after??y.before)===x.after)){x.state='BLOCKED';x.reason='Duplicate proposed SKU in selection';delete x.intent}}
 return {version:'hc.pm.bulk-review/1',field,action,items,writeAuthority:false,executionEnabled:false};
}
export function installPmReviewInterface({root,model,filter,plan,validateIntent,readValue,readDetail,connected}){
 const doc=root.ownerDocument,$=id=>root.querySelector('#'+id),put=(parent,tag,label='')=>{const n=doc.createElement(tag);n.textContent=label;parent.append(n);return n};
 const btn=(parent,label,fn)=>{const b=put(parent,'button',label);b.type='button';b.onclick=fn;return b};
 const select=(parent,options)=>{const s=put(parent,'select');for(const [v,t] of options){const o=put(s,'option',t);o.value=v}return s};
 const labels=[['name','Product name'],['sku','Primary SKU'],['upc','UPC'],['description','Description'],['brandId','Brand ID'],['categoryId','Category ID'],['supplierId','Supplier ID'],['supplierCode','Supplier code'],['supplierCost','Supplier cost'],['retail','Retail'],['active','Active'],['tagIds','Tags'],['issues','Known issues'],['productId','Product ID']];
 const opLabels=[['contains','Contains'],['notContains','Does not contain'],['equals','Equals'],['notEquals','Does not equal'],['startsWith','Starts with'],['endsWith','Ends with'],['empty','Is empty'],['notEmpty','Is not empty'],['gt','Greater than'],['lt','Less than']];
 const section=root.querySelector('.hc-pm'),bar=section?.querySelector('.toolbar');if(!bar)throw Error('PM_REVIEW_LAYOUT_REQUIRED');
 const top=put(bar,'div');top.className='pm-review-toolbar';const msg=put(top,'span');msg.setAttribute('role','status');
 const makeDialog=title=>{const d=put(section,'dialog');d.className='pm-review-modal';const h=put(d,'div');h.className='pm-review-modal-head';put(h,'h2',title);btn(h,'Close',()=>d.close());const body=put(d,'div');body.className='pm-review-modal-body';return {d,body}};
 const columns=makeDialog('Choose visible columns'),filters=makeDialog('Advanced product filters'),bulk=makeDialog('Bulk edit selected products'),review=makeDialog('Review changes'),details=makeDialog('Product details and reference fields');
 // Move existing actual controls, not clones. Existing handlers and layout model remain.
 const oldColumns=$('alphaColumns')?.closest('details');if(oldColumns){for(const n of Array.from(oldColumns.children).filter(n=>n.tagName!=='SUMMARY'))columns.body.append(n);oldColumns.remove()}
 const oldFilters=$('alphaFilterField1')?.closest('details');if(oldFilters)oldFilters.hidden=true;
 btn(top,'Columns',()=>columns.d.showModal());const filterButton=btn(top,'Filters',()=>filters.d.showModal());
 const mode=select(filters.body,[['AND','All conditions (AND)'],['OR','Any condition (OR)']]);const rulesHost=put(filters.body,'div');
 let rules=[],draft=[],activeMode='AND',closed=false,serial=0,selectedSource=null,cache=new Map(),currentPlan=null,planSignature=null;
 const key=t=>JSON.stringify([t.productId,t.variantId]),signature=()=>JSON.stringify(model.selected().map(key).sort());
 const getRows=()=>model.candidates();const profileFilters=new Map();
 const filterState=()=>({rules:rules.map(x=>({...x})),combine:activeMode});
 function showFilterRows(){rulesHost.replaceChildren();for(const [i,r] of draft.entries()){
  const line=put(rulesHost,'div');line.className='pm-rule';const field=select(line,labels),op=select(line,opLabels),v=put(line,'input');field.value=r.field;op.value=r.op;v.value=r.value;v.setAttribute('aria-label','Filter value '+(i+1));field.onchange=()=>r.field=field.value;op.onchange=()=>{r.op=op.value;v.disabled=['empty','notEmpty'].includes(op.value)};v.disabled=['empty','notEmpty'].includes(r.op);v.oninput=()=>r.value=v.value;btn(line,'Remove',()=>{draft.splice(i,1);showFilterRows()});
 }}
 filterButton.onclick=()=>{draft=rules.map(x=>({...x}));mode.value=activeMode;showFilterRows();filters.d.showModal()};
 btn(filters.body,'Add condition',()=>{if(draft.length<20){draft.push({field:'name',op:'contains',value:''});showFilterRows()}});
 btn(filters.body,'Clear',()=>{draft=[];showFilterRows()});
 btn(filters.body,'Apply',()=>{try{filter({},draft,mode.value,readValue);rules=draft.map(x=>({...x}));activeMode=mode.value;profileFilters.set(model.slot(),filterState());filterButton.textContent='Filters ('+rules.length+')';currentPlan=null;model.render();filters.d.close()}catch(e){msg.textContent=e.message}});
 const oldLayout=$('alphaLayout');if(oldLayout){oldLayout.addEventListener('change',()=>{const p=profileFilters.get(model.slot());rules=p?.rules??[];activeMode=p?.combine??'AND';currentPlan=null;filterButton.textContent='Filters ('+rules.length+')';model.render()})}
 const checked=$('alphaCheckedOnly');if(checked){const label=put(top,'label','Selected only ');label.append(checked)}
 const selectVisible=btn(top,'Select visible',()=>{$('alphaBulkVisible')?.click()});btn(top,'Clear selection',()=>{$('alphaBulkClear')?.click();currentPlan=null});
 const hydrate=btn(top,'Load filter details (20)',async()=>{
  if(!connected||closed)return;const targets=getRows().filter(t=>!cache.has(key(t))).slice(0,20);if(!targets.length)return;
  const n=++serial;hydrate.disabled=true;msg.textContent='Loading exact product details…';
  try{for(let i=0;i<targets.length;i+=4){const group=targets.slice(i,i+4),loaded=await Promise.all(group.map(readDetail));if(closed||n!==serial)return;for(const d of loaded)cache.set(key(d),d)}
  if(!closed&&n===serial){model.render();msg.textContent=cache.size+' verified details loaded. Filters apply only to returned candidates.'}}
  catch{if(!closed&&n===serial)msg.textContent='Some details unavailable. Unknown values are excluded.'}finally{if(!closed&&n===serial)hydrate.disabled=false}
 });
 const field=select(bulk.body,labels.filter(([f])=>['name','sku','description','retail','brandId','categoryId','supplierCode','supplierCost'].includes(f))),action=select(bulk.body,[['set','Set value'],['prefix','Ensure prefix'],['suffix','Ensure suffix'],['replace','Find and replace']]),find=put(bulk.body,'input'),value=put(bulk.body,'input'),supplier=put(bulk.body,'input'),bulkStatus=put(bulk.body,'p');
 for(const [el,label] of [[find,'Find literal text'],[value,'New value / prefix / suffix'],[supplier,'Exact supplier ID for cost or code']]){el.placeholder=label;el.setAttribute('aria-label',label)}
 const bulkButton=btn(top,'Bulk edit selected',()=>{bulkStatus.textContent=model.selected().length+' explicitly selected. Hidden selections remain selected.';bulk.d.showModal()});
 const reviewButton=btn(top,'Review changes',()=>{renderReview();review.d.showModal()});
 const reviewTable=put(review.body,'div'),reviewStatus=put(review.body,'p');
 function renderReview(){reviewTable.replaceChildren();const p=currentPlan;if(!p||planSignature!==signature()){reviewStatus.textContent='No current rule-based review. Select products and prepare a rule.';return}reviewStatus.textContent=p.items.filter(x=>x.state==='PROPOSED').length+' proposed · '+p.items.filter(x=>x.state==='UNCHANGED').length+' unchanged · '+p.items.filter(x=>['BLOCKED','UNAVAILABLE'].includes(x.state)).length+' blocked or unavailable. Batch execution requires shared authorization and durable per-item receipts.';
 const table=put(reviewTable,'table'),head=put(table,'thead'),tr=put(head,'tr');for(const h of ['Product','Field','Previous','Proposed','Status'])put(tr,'th',h);const body=put(table,'tbody');for(const x of p.items){const row=put(body,'tr');for(const v of [x.name??x.productId,x.field,x.before??'Unknown',x.after??'—',x.state+(x.reason?' · '+x.reason:'')])put(row,'td',String(v))}
 }
 const prepare=btn(bulk.body,'Prepare reviewed changes',async()=>{
  if(!connected||closed||!model.selected().length)return;const targets=model.selected(),sig=signature(),n=++serial;prepare.disabled=true;currentPlan=null;bulkStatus.textContent='Reading every selected original…';
  try{const rows=[];for(let i=0;i<targets.length;i+=4){rows.push(...await Promise.all(targets.slice(i,i+4).map(readDetail)));if(closed||n!==serial||sig!==signature())return}
   currentPlan=plan({rows,field:field.value,action:action.value,value:value.value,find:find.value,supplierId:supplier.value,validateIntent,readValue});planSignature=sig;renderReview();bulk.d.close();review.d.showModal();
  }catch(e){if(!closed&&n===serial)bulkStatus.textContent=e.message||'Review unavailable'}finally{if(!closed&&n===serial)prepare.disabled=false}
 });
 btn(review.body,'Discard rule review',()=>{currentPlan=null;renderReview()});
 // Preserve individual previews and label tools in native panel; group by workflow.
 const detailPanel=$('alphaDetails');const side=detailPanel?.closest('.panel-content');if(side){
  const menu=select(side,[['summary','Summary / product details'],['references','References and custom fields'],['edit','Individual edit / creation'],['labels','Avery labels'],['pictures','Picture details']]);side.prepend(menu);
  const groups=[...side.querySelectorAll('.detail-section')];const picture=put(side,'div','Image count, ordering and upload are not supplied by the current shared catalog contract. No image placeholders or external URL fetch.');picture.hidden=true;
  const adjust=()=>{const v=menu.value;detailPanel.hidden=v!=='summary';$('alphaEditPopup').hidden=v!=='summary';for(const [i,g] of groups.entries())g.hidden=(i===0?'references':i===1?'edit':'labels')!==v;picture.hidden=v!=='pictures'};
  // Labels are nested in individual edit block in the legacy markup. Move only
  // that existing node to the sidebar so its handlers/IDs are preserved.
  const labelGroup=$('alphaLabelQty')?.closest('.detail-section');if(labelGroup&&labelGroup.parentElement!==side){side.append(labelGroup);if(!groups.includes(labelGroup))groups.push(labelGroup)}
  menu.onchange=adjust;adjust();
 }
 // Actual PO source is a host port, not a synthetic catalog or implicit grant.
 const po=select(top,[['','Select PO (shared queue required)']]);po.disabled=true;const poLoad=btn(top,'PO review',()=>msg.textContent='Product Manager requires its own authorized PO-list and queue ports. Existing receiving-only access is not reused.');
 poLoad.disabled=!connected;
 hydrate.disabled=prepare.disabled=bulkButton.disabled=!connected;
 return {reset(){serial++;cache.clear();currentPlan=null;planSignature=null;hydrate.disabled=!connected;prepare.disabled=!connected;for(const d of [bulk.d,review.d])if(d.open)d.close()},filterRows(rows,detail){let unknown=0;const visible=rows.filter(t=>{const d=detail&&key(detail)===key(t)?detail:cache.get(key(t));const state=filter({...t,...d},rules,activeMode,readValue);if(state===null)unknown++;return state===true});return {visible,unknown}},rowDetail(t){return cache.get(key(t))??null},invalidateDetail(t){if(t)cache.delete(key(t));currentPlan=null},dispose(){closed=true;serial++;cache.clear();currentPlan=null;for(const x of [columns,filters,bulk,review,details])if(x.d.open)x.d.close()}};
}
export function patchPmReviewInterface(html){
 const replace=(from,to)=>{if(html.split(from).length!==2)throw Error('PM_REVIEW_SEAM_CHANGED '+from.slice(0,80));html=html.replace(from,()=>to)};
 const funcs=[pmReviewValue,pmReviewFilter,pmPlanBulk,installPmReviewInterface].map(f=>f.toString()).join('\n');
 replace('const reader=(()=>{',funcs+'\nconst reader=(()=>{');
 replace('disconnected=false,liveWrites}={})','disconnected=false,liveWrites,reviewGet}={})');
 replace('let epoch=0,searchGeneration=0,rowGeneration=0,detail=null,disposed=false,result=null,extraEpoch=0;','let epoch=0,searchGeneration=0,rowGeneration=0,detail=null,disposed=false,result=null,extraEpoch=0,pmReview=null;');
 replace('const clear=()=>{draggedColumn=null;','const clear=()=>{pmReview?.reset();draggedColumn=null;');
 replace('function show(d){detail=d;','function show(d){pmReview?.invalidateDetail(d);detail=d;');
 replace('  const sort=nodes.alphaSort.value;','  if(pmReview){const f=pmReview.filterRows(visible,detail);visible=f.visible;if(f.unknown)extra.alphaFilterStatus.textContent=f.unknown+\' candidate(s) have unknown filter fields. Load details.\';}\n  const sort=nodes.alphaSort.value;');
 replace("const d=detail?.productId===t.productId&&detail?.variantId===t.variantId&&detail?.revision===r.revision?detail:null;","const selectedDetail=detail?.productId===t.productId&&detail?.variantId===t.variantId&&detail?.revision===r.revision?detail:null;const d=selectedDetail??pmReview?.rowDetail(t)??null;");
 replace("if(d)row.className='selected';","if(selectedDetail)row.className='selected';");
 replace("if(d&&workspace)for(const [index,field]","if(selectedDetail&&workspace)for(const [index,field]");
 replace(" return Object.freeze({clear,dispose(){disposed=true;", " if(workspace&&extended){pmReview=installPmReviewInterface({root,connected:!disconnected&&typeof reviewGet==='function',filter:pmReviewFilter,plan:pmPlanBulk,validateIntent:pmMutationIntent,readValue:pmReviewValue,readDetail:async t=>{if(!reviewGet||disposed)throw Error('SESSION_REQUIRED');const readerOne=reader.createReviewedProductReadConsumer({get:reviewGet,target:{productId:t.productId,variantId:t.variantId}});try{return await readerOne.read()}finally{readerOne.dispose()}},model:{candidates:()=>result?.candidates??[],selected:()=>[...bulkTargets.values()],slot:()=>workspace.slot(),render:renderRows}});}\n return Object.freeze({clear,dispose(){pmReview?.dispose();disposed=true;");
 replace('{extended:true,liveWrites,workspace:createWorkspace({buildLabelPrintRequest}),renderLabelPdf:', '{extended:true,liveWrites,reviewGet:protectedGet,workspace:createWorkspace({buildLabelPrintRequest}),renderLabelPdf:');
 const css='.hc-pm .pm-review-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;width:100%}.hc-pm .pm-review-modal{width:min(850px,92vw);max-height:85vh;padding:0;border:1px solid #cbd5e1;border-radius:10px;background:white;color:#243244}.hc-pm .pm-review-modal::backdrop{background:rgba(25,43,60,.48)}.hc-pm .pm-review-modal-head{display:flex;align-items:center;justify-content:space-between;padding:16px;border-bottom:1px solid #dce3ea}.hc-pm .pm-review-modal-body{padding:16px;overflow:auto;display:grid;gap:10px}.hc-pm .pm-rule{display:grid;grid-template-columns:1fr 1fr 1fr auto;gap:8px;margin:6px 0}.hc-pm [hidden]{display:none!important}.hc-pm .workspace{align-items:start}.hc-pm .table-wrap{overflow:auto}.hc-pm aside{max-height:calc(100vh - 180px);overflow:auto}.hc-pm .pm-review-modal #alphaColumns{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px}.hc-pm .pm-review-modal #alphaColumns label{background:#f4f6fa;padding:8px;border-radius:6px}.hc-pm .pm-review-modal table{width:100%;border-collapse:collapse}.hc-pm .pm-review-modal td,.hc-pm .pm-review-modal th{padding:8px;text-align:left;border-bottom:1px solid #ddd}@media(max-width:700px){.hc-pm .pm-rule{grid-template-columns:1fr}.hc-pm aside{max-height:none}}';
 replace('</style>',css+'</style>');

 return html;
}
