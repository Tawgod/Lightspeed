// PAM v0.8-inspired review enhancement for the existing mounted PM grid.
// Retains existing consumer, selected-item editor, writer, layout controls and labels.
// No independent auth, provider, saved product store or browser write loop.
import {readFileSync} from 'node:fs';
import {arrangeProductGrid} from './grid-workspace.mjs';
const workspaceCss = readFileSync(new URL('./grid-workspace.css', import.meta.url), 'utf8');

export function pmReviewValue(row,field){
 if(field==='retail')return row.retail?.currency==='USD'&&row.retail?.basis==='price_excluding_tax'?row.retail.amount:undefined;
 if(field==='supplierCode'||field==='supplierCost'||field==='supplierId'){
  const s=row.supplierLinks;if(!Array.isArray(s)||s.length!==1)return undefined;
  return field==='supplierCode'?s[0].supplierCode:field==='supplierId'?s[0].supplierId:s[0].cost?.currency==='USD'&&s[0].cost?.basis==='supplier_price'?s[0].cost.amount:undefined;
 }
 if(field==='upc')return Array.isArray(row.identifiers)?row.identifiers.filter(c=>c.kind==='UPC').map(c=>c.value):undefined;
 if(field==='identifiers')return Array.isArray(row.identifiers)?row.identifiers.map(c=>c.kind+': '+c.value):undefined;
 if(field==='active')return typeof row.active==='boolean'?(row.active?'Active':'Inactive'):undefined;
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
 const allowed=new Set(['name','sku','upc','description','brandId','categoryId','supplierId','supplierCode','supplierCost','retail','active','tagIds','issues','productId','brand','category','supplier']);
 const number=x=>typeof x==='string'&&/^(0|[1-9]\d{0,11})(\.\d{1,6})?$/.test(x);
 const scaled=x=>{const [a,b='']=x.split('.');return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'))};
 const states=rules.map(r=>{
  if(!allowed.has(r.field)||!['contains','notContains','equals','notEquals','startsWith','endsWith','empty','notEmpty','gt','lt'].includes(r.op)||typeof r.value!=='string'||r.value.length>256)throw Error('Invalid filter condition');
  if(['gt','lt'].includes(r.op)&&(!['retail','supplierCost'].includes(r.field)||!number(r.value)))throw Error('Use a valid monetary filter');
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
  const item={productId:d.productId,variantId:d.variantId,name:d.name,before:before??null,field,revision:d.revision,observedAt:d.observedAt};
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
 return {version:'hc.pm.bulk-review/1',field,action,rule:{value,find,...(supplierId?{supplierId}:{})},items,writeAuthority:false,executionEnabled:false};
}
// Compare only immutable effect evidence, not presentation timestamps. A changed
// original or eligibility invalidates the whole preview; do not silently rebase.
export function pmRevalidateReview(before,after){
 if(!before||!after||before.version!=='hc.pm.bulk-review/1'||after.version!==before.version||before.field!==after.field||before.action!==after.action||JSON.stringify(before.rule)!==JSON.stringify(after.rule)||before.items.length!==after.items.length)throw Error('Review changed; prepare again.');
 for(let i=0;i<before.items.length;i++){const a=before.items[i],b=after.items[i];for(const k of ['productId','variantId','revision','field','state','before','after','intent'])if(JSON.stringify(a[k])!==JSON.stringify(b[k]))throw Error('An original or proposed effect changed; prepare again.');if(typeof a.observedAt!=='string'||typeof b.observedAt!=='string'||b.observedAt<a.observedAt)throw Error('Current observation unavailable.');}
 return {...after,filterContext:before.filterContext,revalidated:true,writeAuthority:false,executionEnabled:false};
}
// Reuse the released Scanner product.create validator and extend only its
// input presentation to multiple supported typed codes.
export function pmBuildCreateIntent(values,extraCodes,scannerIntent){
 if(typeof scannerIntent!=='function'||!Array.isArray(extraCodes)||extraCodes.length>15)throw Error('Up to 15 additional identifiers');
 const input=scannerIntent(values),seen=new Set(input.codes.map(x=>JSON.stringify([x.kind,x.value])));
 for(const c of extraCodes){
  if(!c||typeof c.kind!=='string'||typeof c.value!=='string')throw Error('Invalid additional identifier');
  if(!c.value&&!c.kind)continue;
  const code=c.kind==='CUSTOM'?scannerIntent({name:values.name,sku:c.value,retail:values.retail}).codes[0]:scannerIntent({name:values.name,sku:values.sku,retail:values.retail,codeKind:c.kind,code:c.value}).codes[1];
  if(!code)throw Error('Choose an exact supported identifier');
  const k=JSON.stringify([code.kind,code.value]);if(seen.has(k))throw Error('Duplicate identifier');seen.add(k);input.codes.push(code);
 }
 if(JSON.stringify({operation:'product.create',requestId:'00000000-0000-4000-8000-000000000000',input}).length>4096)throw Error('Product request is too large.');
 return input;
}
export function pmVerifiedReceipt(response,requestId,expectedProductId=null){
 const b=response?.body,uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 return response?.status===200&&b?.retryAllowed===false&&b.state==='verified'&&b.result?.requestId===requestId&&uuid(b.result.providerId)&&/^alpha2-[a-f0-9]{64}$/.test(b.result.revision??'')&&(expectedProductId===null||b.result.providerId===expectedProductId);
}
function mountPmExpandedCreate({root,doc,review,creation,available,get,closed}){
 const host=review.parentElement,section=doc.createElement('div');section.className='pm-create-fields';host.insertBefore(section,review);
 const put=(parent,tag,label='')=>{const n=doc.createElement(tag);n.textContent=label;parent.append(n);return n};
 const btn=(p,t,fn)=>{const b=put(p,'button',t);b.type='button';b.onclick=fn;return b};
 const label=(t,tag='input')=>{const l=put(section,'label',t),x=put(l,tag);x.setAttribute('aria-label',t);return x};
 const option=(p,v,t)=>{const o=put(p,'option',t);o.value=v;return o};
 const brand=label('Brand','select'),category=label('Category','select'),supplier=label('Primary supplier','select'),supplierCode=label('Supplier item code'),supplierPrice=label('Supplier cost (USD ex-tax)'),description=label('Description','textarea'),track=label('Track inventory','select');
 supplierPrice.inputMode='decimal';supplierPrice.maxLength=17;description.maxLength=2000;description.rows=3;supplierCode.maxLength=256;
 option(track,'','Provider default');option(track,'yes','Yes');option(track,'no','No');
 const refs=[['brands',brand],['categories',category],['suppliers',supplier]],admitted=new Map();
 const resetRefs=()=>{admitted.clear();for(const [,el] of refs){el.replaceChildren();option(el,'','Not specified');el.disabled=true}};
 resetRefs();
 const loadRefs=btn(section,'Load brands, categories and suppliers',async()=>{if(!available()||closed())return;loadRefs.disabled=true;try{const lists=[];for(const [route,el] of refs){const r=await get('/api/hc/v1/'+route);if(closed())return;if(r.status!==200||r.body?.version!=='hc.alpha.read/1'||r.body.readOnly!==true||!Array.isArray(r.body.data)||r.body.data.length>5000||r.body.data.some(x=>typeof x?.id!=='string'||typeof x.name!=='string')||new Set(r.body.data.map(x=>x.id)).size!==r.body.data.length)throw Error('Invalid reference list');lists.push([el,r.body.data]);}if(closed())return;for(const [el,items] of lists){el.replaceChildren();option(el,'','Not specified');admitted.set(el,new Set(items.map(x=>x.id)));for(const item of items)option(el,item.id,item.name);el.disabled=false;}creation.textContent='Reference choices loaded.'}catch{if(!closed()){resetRefs();creation.textContent='Reference choices unavailable.'}}finally{if(!closed())loadRefs.disabled=false}});
 const codes=put(section,'div'),entries=[];codes.className='pm-create-codes';put(section,'p','Additional identifiers retain their exact values. Invoice-only or unknown source fields do not become product properties.');
 const add=btn(section,'Add identifier',()=>{if(!available()||closed()||entries.length>=15)return;const row=put(codes,'div');row.className='pm-rule';const kind=put(row,'select');option(kind,'','Type');for(const k of ['CUSTOM','UPC','EAN','ISBN','ITF','JAN'])option(kind,k,k);const value=put(row,'input');value.maxLength=256;value.setAttribute('aria-label','Additional exact identifier');const entry={row,kind,value};entries.push(entry);btn(row,'Remove',()=>{if(!available()||closed())return;entries.splice(entries.indexOf(entry),1);row.remove();add.disabled=false});add.disabled=entries.length>=15});
 const chosen=el=>{if(el.value&&!admitted.get(el)?.has(el.value))throw Error('Choose a returned current reference');return el.value};
 return {build(base){const values={...base,brandId:chosen(brand),categoryId:chosen(category),supplierId:chosen(supplier),supplierCode:supplierCode.value.trim(),supplierPrice:supplierPrice.value.trim(),description:description.value.trim(),trackInventory:track.value};return pmBuildCreateIntent(values,entries.map(x=>({kind:x.kind.value,value:x.value.value.trim()})),scannerProductIntent)},clear(){for(const x of [brand,category,supplier,supplierCode,supplierPrice,description,track])x.value='';for(const x of entries.splice(0))x.row.remove();add.disabled=false}};
}

// Only one reviewed field may use the existing individual writer. Batch proposals
// stay review-only until the shared batch contract supplies per-item receipts.
export function buildPmGridDraft(detail, field, raw, validate) {
 const value = field === 'description' && !raw.trim() ? null : raw.trim();
 const {input} = validate(detail, field, value);
 return {status:'PREVIEW_ONLY',executionEnabled:false,productId:detail.productId,
  variantId:detail.variantId,revision:detail.revision,observedAt:detail.observedAt,
  field,original:detail[field],proposed:field==='retail'?{...detail.retail,amount:input.value}:input.value};
}

export function pmDraftIntent(draft, detail, validate) {
 if (!draft || !detail || draft.productId !== detail.productId ||
     draft.variantId !== detail.variantId || draft.revision !== detail.revision ||
     !['name','retail','sku','description','categoryId'].includes(draft.field) ||
     JSON.stringify(draft.original) !== JSON.stringify(detail[draft.field])) {
  throw Error('The original changed or is unavailable. Select the product and review it again.');
 }
 const next = draft.field === 'retail' ? draft.proposed?.amount : draft.proposed;
 return validate(detail, draft.field, next);
}

export function filterPurchaseOrders(items,status,from,through,sort){
 const state=p=>String(p.status??'').trim().toLowerCase();
 const groups={open:['open','sent','dispatched','pending'],received:['received'],closed:['closed','cancelled']};
 const day=p=>/^\d{4}-\d{2}-\d{2}/.test(p.date??'')?p.date.slice(0,10):'';
 return items.filter(p=>(status==='all'||groups[status]?.includes(state(p)))&&
  (!from||day(p)&&day(p)>=from)&&(!through||day(p)&&day(p)<=through))
  .sort((a,b)=>(sort==='status'?state(a).localeCompare(state(b)):0)||
   (!day(a)||!day(b)?Number(!day(a))-Number(!day(b)):(sort==='early'?1:-1)*day(a).localeCompare(day(b)))||a.poId.localeCompare(b.poId));
}

export function productNameProbes(query){
 const words=query.split(/[^\p{L}\p{N}]+/u).filter(word=>word.length>=3);
 const parts=[...words.map(word=>word.slice(0,4)),...words.filter(word=>word.length>=7).map(word=>word.slice(-4))];
 return [...new Map(parts.filter(part=>part.toLowerCase()!==query.toLowerCase()).map(part=>[part.toLowerCase(),part])).values()].slice(0,3);
}
export async function searchPmMatches(query,namespace,lookup){
 const primary=await lookup(query,namespace);
 if(namespace||primary.candidates.length)return primary;
 const keys=new Map();
 const probes=await Promise.allSettled(productNameProbes(query).map(term=>lookup(term,'')));
 for(const response of probes){
  if(response.status!=='fulfilled'||response.value.revision!==primary.revision)continue;
  for(const t of response.value.candidates){
   const key=JSON.stringify([t.productId,t.variantId]);
   if(!keys.has(key))keys.set(key,{target:t,verify:response.value.verify});
  }
 }
 return {...primary,broadened:keys.size>0,partial:probes.some(x=>x.status==='rejected'||x.value.revision!==primary.revision),
  candidates:[...keys.values()].map(x=>x.target),
  verify:t=>keys.get(JSON.stringify([t.productId,t.variantId])).verify(t)};
}

export function installPmReviewInterface({root,model,filter,plan,revalidate,validateIntent,readValue,readDetail,readPoList,loadPo,findProducts,appendProducts,readReferences,connected}){
 const doc=root.ownerDocument,$=id=>root.querySelector('#'+id),put=(parent,tag,label='')=>{const n=doc.createElement(tag);n.textContent=label;parent.append(n);return n};
 const btn=(parent,label,fn)=>{const b=put(parent,'button',label);b.type='button';b.onclick=fn;return b};
 const select=(parent,options)=>{const s=put(parent,'select');for(const [v,t] of options){const o=put(s,'option',t);o.value=v}return s};
 const labels=[['name','Product name'],['sku','Primary SKU'],['upc','UPC'],['description','Description'],['brandId','Brand ID'],['categoryId','Category ID'],['supplierId','Supplier ID'],['supplierCode','Supplier code'],['supplierCost','Supplier cost'],['retail','Retail'],['active','Active'],['tagIds','Tags'],['issues','Known issues'],['productId','Product ID'],['brand','Brand name'],['category','Category name'],['supplier','Supplier name']];
 const opLabels=[['contains','Contains'],['notContains','Does not contain'],['equals','Equals'],['notEquals','Does not equal'],['startsWith','Starts with'],['endsWith','Ends with'],['empty','Is empty'],['notEmpty','Is not empty'],['gt','Greater than'],['lt','Less than']];
 const section=root.querySelector('.hc-pm'),bar=section?.querySelector('.toolbar');if(!bar)throw Error('PM_REVIEW_LAYOUT_REQUIRED');
 const top=put(bar,'div');top.className='pm-review-toolbar';const msg=put(top,'span');msg.setAttribute('role','status');
 const makeDialog=title=>{const d=put(section,'dialog');d.className='pm-review-modal';const h=put(d,'div');h.className='pm-review-modal-head';put(h,'h2',title);btn(h,'Close',()=>d.close());const body=put(d,'div');body.className='pm-review-modal-body';return {d,body}};
 const columns=makeDialog('Choose visible columns'),filters=makeDialog('Advanced product filters'),bulk=makeDialog('Bulk edit selected products'),review=makeDialog('Review changes'),custom=makeDialog('Manage shared custom fields');
 const customNotice=put(custom.body,'p','Custom fields belong to the shared Hobby Corner catalog. Definition creation and value writes require the authorized Foundation contract; no local-only or fake field can be created.');customNotice.className='pm-capability-note';put(custom.body,'p','Existing shared definitions are not supplied by the current deployed read contract.');
 // Move existing actual controls, not clones. Existing handlers and layout model remain.
 const oldColumns=$('alphaColumns')?.closest('details');if(oldColumns){for(const n of Array.from(oldColumns.children).filter(n=>n.tagName!=='SUMMARY'))columns.body.append(n);oldColumns.remove()}
 const oldFilters=$('alphaFilterField1')?.closest('details');if(oldFilters)oldFilters.hidden=true;
 const layout=$('alphaLayout');if(layout?.parentElement?.tagName==='LABEL')top.append(layout.parentElement);const rename=$('alphaRenameLayout'),layoutName=$('alphaLayoutName');if(rename&&layoutName){if(layoutName.parentElement?.tagName==='LABEL')columns.body.prepend(layoutName.parentElement);columns.body.prepend(rename)}
 btn(top,'Columns / layouts',()=>columns.d.showModal());const filterButton=btn(top,'Filters',()=>filters.d.showModal());
 const mode=select(filters.body,[['AND','All conditions (AND)'],['OR','Any condition (OR)']]);const rulesHost=put(filters.body,'div');
 let rules=[],draft=[],activeMode='AND',closed=false,serial=0,selectedSource=null,cache=new Map(),currentPlan=null,planSignature=null;
 const key=t=>JSON.stringify([t.productId,t.variantId]),signature=()=>JSON.stringify(model.selected().map(key).sort());
 const getRows=()=>model.candidates();const profileFilters=new Map();let poEpoch=0;const poOptions=new Map();
 const detailOrders=new Map(),profileSort=new Map();let activeProfile=model.slot(),dragged=null;
 const filterState=()=>({rules:rules.map(x=>({...x})),combine:activeMode});
 const referenceNames={brand:new Map(),category:new Map(),supplier:new Map()};let sortField=null,sortAsc=true;
 const displayValue=(d,field)=>{if(field==='brand'||field==='category'){const k=field==='brand'?'brandId':'categoryId',v=d[k];return v===null?null:referenceNames[field].get(v)}if(field==='supplier'){if(!Array.isArray(d.supplierLinks))return undefined;const names=d.supplierLinks.map(x=>referenceNames.supplier.get(x.supplierId));return names.some(x=>x===undefined)?undefined:names}return readValue(d,field)};
 const refButton=btn(top,'Load reference names',async()=>{if(!connected||!readReferences||closed)return;refButton.disabled=true;try{const refs=await readReferences();if(closed)return;for(const k of ['brand','category','supplier'])referenceNames[k]=new Map(refs[k].map(x=>[x.id,x.name]));model.render();msg.textContent='Brand, category and supplier names loaded.'}catch{if(!closed)msg.textContent='Reference names unavailable.'}finally{if(!closed)refButton.disabled=false}});refButton.disabled=!connected||!readReferences;
 const hiddenStatus=$('alphaFilterStatus');if(hiddenStatus)top.append(hiddenStatus);
 function showFilterRows(){rulesHost.replaceChildren();for(const [i,r] of draft.entries()){
  const line=put(rulesHost,'div');line.className='pm-rule';const field=select(line,labels),op=select(line,opLabels),v=put(line,'input');field.value=r.field;op.value=r.op;v.value=r.value;v.setAttribute('aria-label','Filter value '+(i+1));field.onchange=()=>r.field=field.value;op.onchange=()=>{r.op=op.value;v.disabled=['empty','notEmpty'].includes(op.value)};v.disabled=['empty','notEmpty'].includes(r.op);v.oninput=()=>r.value=v.value;btn(line,'Remove',()=>{draft.splice(i,1);showFilterRows()});
 }}
 const filterStatus=put(filters.body,'p');filterStatus.setAttribute('role','status');
 filterButton.onclick=()=>{filterStatus.textContent='';draft=rules.map(x=>({...x}));mode.value=activeMode;showFilterRows();filters.d.showModal()};
 btn(filters.body,'Add condition',()=>{if(draft.length<20){draft.push({field:'name',op:'contains',value:''});showFilterRows()}});
 btn(filters.body,'Clear',()=>{draft=[];showFilterRows()});
 btn(filters.body,'Apply',()=>{try{filter({},draft,mode.value,displayValue);if(draft.some(r=>!['empty','notEmpty'].includes(r.op)&&!r.value))throw Error('Enter a value for each condition');rules=draft.map(x=>({...x}));activeMode=mode.value;profileFilters.set(model.slot(),filterState());filterButton.textContent='Filters ('+rules.length+')';model.render();filters.d.close()}catch(e){filterStatus.textContent=e.message}});
 const oldLayout=$('alphaLayout');if(oldLayout){oldLayout.addEventListener('change',()=>{profileSort.set(activeProfile,{sortField,sortAsc,issues:issues.checked,active:$('alphaActiveOnly')?.checked??false,local:$('alphaFilter').value,sort:$('alphaSort').value});activeProfile=model.slot();const p=profileFilters.get(activeProfile),order=profileSort.get(activeProfile);rules=p?.rules??[];activeMode=p?.combine??'AND';sortField=order?.sortField??null;sortAsc=order?.sortAsc??true;issues.checked=order?.issues??false;if($('alphaActiveOnly'))$('alphaActiveOnly').checked=order?.active??false;$('alphaFilter').value=order?.local??'';$('alphaSort').value=order?.sort??'source';filterButton.textContent='Filters ('+rules.length+')';model.render();bindDetails()})}
 const issueLabel=put(top,'label','Known issues only '),issues=put(issueLabel,'input');issues.type='checkbox';issues.onchange=()=>{currentPlan=null;model.render()};
 const checked=$('alphaCheckedOnly');if(checked){const label=put(top,'label','Selected only ');label.append(checked)}
 const selectVisible=btn(top,'Select visible',()=>{$('alphaBulkVisible')?.click()});btn(top,'Clear selection',()=>{$('alphaBulkClear')?.click();currentPlan=null});
 let nameLoad=null,hydrateEpoch=0;
 const ensureNames=()=>nameLoad??=(refButton.disabled?Promise.resolve():Promise.resolve(refButton.onclick()));
 const hydrate=btn(top,'Load next 20 product details',async()=>{
  if(!connected||closed)return;const targets=getRows().filter(t=>!cache.has(key(t))).slice(0,20);if(!targets.length)return;
  if(hydrate.disabled)return;const n=hydrateEpoch,revision=model.revision();hydrate.disabled=true;msg.textContent='Loading product details…';
  try{for(let i=0;i<targets.length;i+=4){const group=targets.slice(i,i+4),loaded=await Promise.all(group.map(readDetail));if(closed||n!==hydrateEpoch)return;for(const d of loaded){if(d.revision!==revision)throw Error('Catalog changed');cache.set(key(d),d)}}
  if(!closed&&n===hydrateEpoch){model.render();msg.textContent=cache.size+' products loaded for comparison.'}}
  catch{if(!closed&&n===hydrateEpoch){model.render();msg.textContent='Some details are unavailable. Filters requiring those values exclude those rows.'}}finally{if(!closed&&n===hydrateEpoch)hydrate.disabled=false}
 });
 const field=select(bulk.body,labels.filter(([f])=>['name','sku','description','retail','brandId','categoryId','supplierCode','supplierCost'].includes(f))),action=select(bulk.body,[['set','Set value'],['prefix','Ensure prefix'],['suffix','Ensure suffix'],['replace','Find and replace']]),find=put(bulk.body,'input'),value=put(bulk.body,'input'),supplier=put(bulk.body,'input'),bulkStatus=put(bulk.body,'p');
 for(const [el,label] of [[find,'Find literal text'],[value,'New value / prefix / suffix'],[supplier,'Exact supplier ID for cost or code']]){el.placeholder=label;el.setAttribute('aria-label',label)}
 const hiddenLabel=put(bulk.body,'label','Include checked products hidden by filters '),includeHidden=put(hiddenLabel,'input');includeHidden.type='checkbox';
 const hiddenCount=()=>{const visible=new Set(model.visible().map(key));return model.selected().filter(t=>!visible.has(key(t))).length;};
 const bulkButton=btn(top,'Bulk edit selected',()=>{includeHidden.checked=false;bulkStatus.textContent=model.selected().length+' explicitly selected · '+hiddenCount()+' hidden by filters.';bulk.d.showModal()});
 const reviewButton=btn(top,'Review changes',()=>{renderReview();review.d.showModal()});reviewButton.className='primary';
 const reviewTable=put(review.body,'div'),reviewStatus=put(review.body,'p');
 function renderReview(){reviewTable.replaceChildren();const p=planSignature===signature()?currentPlan:null,legacy=model.drafts();if(legacy.length){
  const t=put(reviewTable,'table'),h=put(put(t,'thead'),'tr');
  for(const title of ['Product','Field','Previous','Proposed',''])put(h,'th',title);
  const rows=put(t,'tbody'),format=v=>v&&typeof v==='object'?(v.amount!==undefined?v.currency+' '+v.amount:JSON.stringify(v)):String(v??'—');
  for(const x of legacy){
   const row=put(rows,'tr'),target=getRows().find(r=>key(r)===key(x));
   for(const v of [target?.name??x.productId,x.field,format(x.original),format(x.proposed)])put(row,'td',v);
   const actions=put(row,'td');
   btn(actions,'Undo',()=>{model.removeDraft(x);renderReview()});
   if(model.saveDraft&&!p&&legacy.length===1&&['name','sku','retail','description','categoryId'].includes(x.field)){
    const save=btn(actions,'Review & save',async()=>{
     save.disabled=true;
     try{
      const current=()=>!closed&&review.d.open&&model.drafts().length===1&&JSON.stringify(model.drafts()[0])===JSON.stringify(x);
      const d=await readDetail(x);if(!current())return;
      const intent=pmDraftIntent(x,d,validateIntent);
      await model.saveDraft(intent,current,()=>{model.removeDraft(x);cache.delete(key(x));renderReview();return model.refreshTarget(x)});
      if(current())reviewStatus.textContent=$('alphaWriteStatus').textContent;
     }catch(e){if(!closed)reviewStatus.textContent=e.message}
     finally{save.disabled=false}
    });
   }
  }
 }if(!p||planSignature!==signature()){reviewStatus.textContent=legacy.length?'Review the original and proposed values before saving. Multiple changes require the shared batch writer.':'No staged changes.';return}reviewStatus.textContent=p.items.filter(x=>x.state==='PROPOSED').length+' proposed · '+p.items.filter(x=>x.state==='UNCHANGED').length+' unchanged · '+p.items.filter(x=>['BLOCKED','UNAVAILABLE'].includes(x.state)).length+' blocked or unavailable. Batch execution requires shared authorization and durable per-item receipts.';
 const table=put(reviewTable,'table'),head=put(table,'thead'),tr=put(head,'tr');for(const h of ['Product','Field','Previous','Proposed','Status'])put(tr,'th',h);const body=put(table,'tbody');for(const x of p.items){const row=put(body,'tr');for(const v of [x.name??x.productId,x.field,x.before??'Unknown',x.after??'—',x.state+(x.reason?' · '+x.reason:'')])put(row,'td',String(v))}
 }
 const prepare=btn(bulk.body,'Prepare reviewed changes',async()=>{
  if(!connected||closed||!model.selected().length)return;if(hiddenCount()&&!includeHidden.checked){bulkStatus.textContent='Some checked products are hidden by filters. Clear the hidden selections or explicitly include them.';return}const targets=model.selected(),sig=signature(),n=++serial,rule={field:field.value,action:action.value,value:value.value,find:find.value,supplierId:supplier.value};prepare.disabled=true;currentPlan=null;bulkStatus.textContent='Reading every selected original…';
  try{const rows=[];for(let i=0;i<targets.length;i+=4){rows.push(...await Promise.all(targets.slice(i,i+4).map(readDetail)));if(closed||n!==serial||sig!==signature())return}
   if(JSON.stringify(rule)!==JSON.stringify({field:field.value,action:action.value,value:value.value,find:find.value,supplierId:supplier.value}))throw Error('Rule changed while originals were being read. Prepare again.');
   currentPlan=plan({rows,...rule,validateIntent,readValue});currentPlan.filterContext=filterState();planSignature=sig;refreshGrid();renderReview();bulk.d.close();review.d.showModal();
  }catch(e){if(!closed&&n===serial)bulkStatus.textContent=e.message||'Review unavailable'}finally{if(!closed&&n===serial)prepare.disabled=false}
 });
 const recheck=btn(review.body,'Revalidate reviewed originals',async()=>{if(!connected||closed||!currentPlan||planSignature!==signature())return;const before=currentPlan,n=++serial,sig=signature(),targets=model.selected();recheck.disabled=true;reviewStatus.textContent='Rechecking exact originals…';try{const rows=[];for(let i=0;i<targets.length;i+=4){rows.push(...await Promise.all(targets.slice(i,i+4).map(readDetail)));if(closed||n!==serial||sig!==signature()||currentPlan!==before)return}const after=plan({rows,field:before.field,action:before.action,...before.rule,validateIntent,readValue});currentPlan=revalidate(before,after);renderReview();reviewStatus.textContent+=' Originals revalidated; execution still requires shared batch authority.'}catch(e){if(!closed&&n===serial){currentPlan=null;renderReview();reviewStatus.textContent=e.message||'Review no longer current.'}}finally{if(!closed&&n===serial)recheck.disabled=false}});recheck.disabled=!connected;
 btn(review.body,'Discard rule review',()=>{currentPlan=null;refreshGrid();renderReview()});
 // Preserve individual previews and label tools in native panel; group by workflow.
 const detailPanel=$('alphaDetails');const side=detailPanel?.closest('.panel-content');if(side){
  const menu=select(side,[['summary','Summary'],['details','Product details'],['references','References and custom fields'],['edit','Individual edit / creation'],['labels','Avery labels'],['pictures','Picture details']]);side.prepend(menu);
  const groups=[...side.querySelectorAll('.detail-section')];const picture=put(side,'div');picture.hidden=true;const pn=put(picture,'p','Image retrieval, ordering and upload are not connected. Positions below are the demo layout, not an assertion that an image is missing.');pn.className='pm-capability-note';for(let i=1;i<=6;i++){const card=put(picture,'section');card.className='pm-picture-slot';put(card,'strong',i===1?'1 — Primary':'Position '+i);const preview=put(card,'div','Image not retrieved');preview.className='pm-picture-preview';for(const label of ['Move up','Move down','Clear']){const b=btn(card,label,()=>{});b.disabled=true;}}
  const summary=put(side,'div');summary.className='pm-product-summary';const summaryRows=()=>{summary.replaceChildren();const d=model.detail();if(!d){put(summary,'p','Select a product to see its details.');return}
   put(summary,'h3',d.name??'Selected product');
   for(const [label,k] of [['SKU','sku'],['UPC','upc'],['Brand','brand'],['Category','category'],['Supplier code','supplierCode'],['Supply cost','supplierCost'],['Retail price','retail']]){
    const line=put(summary,'div');line.className='detail-row';put(line,'span',label);const v=displayValue(d,k);put(line,'span',v==null?'—':Array.isArray(v)?v.join(' · ')||'—':['supplierCost','retail'].includes(k)?'$'+v:String(v));
   }
  };model.summaryChanged=summaryRows;
  const adjust=()=>{const v=menu.value;summary.hidden=v!=='summary';if(!summary.hidden)summaryRows();detailPanel.hidden=v!=='details';$('alphaEditPopup').hidden=v!=='details';for(const [i,g] of groups.entries())g.hidden=(i===0?'references':i===1?'edit':'labels')!==v;picture.hidden=v!=='pictures'};
  // Labels are nested in individual edit block in the legacy markup. Move only
  // that existing node to the sidebar so its handlers/IDs are preserved.
  const labelGroup=$('alphaLabelQty')?.closest('.detail-section');if(labelGroup&&labelGroup.parentElement!==side){side.append(labelGroup);if(!groups.includes(labelGroup))groups.push(labelGroup)}
  menu.onchange=adjust;adjust();btn(top,'Custom fields',()=>custom.d.showModal());
 }
 // Actual PO source is a host port, not a synthetic catalog or implicit grant.
 const lookup=makeDialog('Add Items'),purchase=makeDialog('Purchase Order');
 const term=put(lookup.body,'input');term.placeholder='Name or exact identifier';term.setAttribute('aria-label','Name or exact identifier');
 const kinds=select(lookup.body,[['','Product name'],...['SKU','CUSTOM','UPC','EAN','ISBN','ITF','JAN'].map(k=>[k,k])]);
 kinds.setAttribute('aria-label','Lookup type');
 const matches=put(lookup.body,'div'),lookupStatus=put(lookup.body,'p');lookupStatus.setAttribute('role','status');
 let lookupEpoch=0,listEpoch=0;
 async function findMatches(){
  if(!term.value.trim())return;
  const ticket=++lookupEpoch, listVersion=listEpoch;
  matches.replaceChildren();lookupStatus.textContent='Searching Lightspeed…';
  try{
   const mode=kinds.value, query=term.value.trim();
   const result=await searchPmMatches(mode?query:query.replace(/\s+/g,' '),mode,findProducts);
   if(closed||ticket!==lookupEpoch||listVersion!==listEpoch||!lookup.d.open)return;
   lookupStatus.textContent=result.candidates.length?(result.broadened?'Possible matches from shorter search terms. Choose an item to add.':'Choose an item to add.'):(result.partial?'Some search terms were unavailable. Try a shorter name or an exact code.':'No candidates returned. Try a shorter name or an exact code.');
   for(const t of result.candidates){
    const add=btn(matches,'Add '+t.name,async()=>{
     add.disabled=true;
     try{
      const verified=await result.verify(t);
      if(closed||ticket!==lookupEpoch||listVersion!==listEpoch||!lookup.d.open)return;
      const count=appendProducts({revision:result.revision,candidates:[t]},[verified]);
      lookupStatus.textContent=count?'Added '+t.name: 'Already in the list';
     }catch{if(!closed&&ticket===lookupEpoch)lookupStatus.textContent='Could not verify or add the item.'}
     finally{add.disabled=false}
    });
   }
  }catch{if(!closed&&ticket===lookupEpoch)lookupStatus.textContent='Catalog lookup is unavailable.'}
 }
 btn(lookup.body,'Search Lightspeed',findMatches);
 term.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();findMatches()}};
 lookup.d.addEventListener('close',()=>{lookupEpoch++;matches.replaceChildren();lookupStatus.textContent=''});
 const seed=put(filters.body,'input');seed.placeholder='Catalog starting term';seed.setAttribute('aria-label','Catalog starting term');
 put(filters.body,'p','Load a bounded Lightspeed name search into this list. Apply conditions to narrow the loaded results.');
 const loadGroup=btn(filters.body,'Load catalog candidates',async()=>{
  if(!seed.value.trim()){filterStatus.textContent='Enter a catalog starting term.';return}
  loadGroup.disabled=true;const listVersion=listEpoch;
  try{const result=await findProducts(seed.value.trim(),'');if(closed||listVersion!==listEpoch)return;
   const added=appendProducts(result,[]);filterStatus.textContent=added+' added · '+result.candidates.length+' returned. Catalog-wide filtering requires the shared catalog query.';
  }catch{if(!closed)filterStatus.textContent='Catalog lookup is unavailable or the catalog revision changed.'}
  finally{loadGroup.disabled=!connected}
 });loadGroup.disabled=!connected;
 let selectedPo='';
 const poStatus=select(purchase.body,[['open','Open'],['received','Received'],['closed','Closed'],['all','All statuses']]);
 poStatus.setAttribute('aria-label','PO status');
 const dateField=(label)=>{const l=put(purchase.body,'label',label+' '),d=put(l,'input');d.type='date';return d};
 const from=dateField('From'),through=dateField('Through');
 const orderBy=select(purchase.body,[['supplier','Supplier, then newest date'],['recent','Newest date'],['early','Oldest date'],['status','Status']]);
 orderBy.setAttribute('aria-label','PO sort');
 const poNotice=put(purchase.body,'p');poNotice.setAttribute('role','status');
 const poList=put(purchase.body,'ul');poList.className='pm-po-list';
 const poLoad=btn(purchase.body,'Reload purchase orders',refreshPo);
 const poPage=btn(purchase.body,'Load next 20 PO products',()=>openPo(selectedPo,true));poPage.hidden=true;
 let poOffset=0,pagePo=null,loadingItems=false,pagesRead=false;
 const supplierName=p=>p.supplierName||referenceNames.supplier.get(p.supplierId)||'Supplier unavailable';
 function renderPoList(){
  poList.replaceChildren();
  const items=filterPurchaseOrders([...poOptions.values()],poStatus.value,from.value,through.value,orderBy.value);
  if(orderBy.value==='supplier')items.sort((a,b)=>supplierName(a).localeCompare(supplierName(b)));
  for(const p of items){
   const row=put(poList,'li'),button=btn(row,'',()=>openPo(p.poId,false));
   button.disabled=loadingItems;
   put(button,'strong',supplierName(p));
   put(button,'span',[p.date?.slice(0,10),p.number?'PO '+p.number:p.name||'Purchase order',p.status].filter(Boolean).join(' · '));
   if(selectedPo===p.poId)button.setAttribute('aria-current','true');
  }
  poPage.hidden=!pagePo||pagePo!==selectedPo;
  poPage.disabled=loadingItems;
 }
 for(const control of [poStatus,from,through,orderBy])control.onchange=renderPoList;
 async function refreshPo(){
  if(!connected||!readPoList||closed||poLoad.disabled||loadingItems)return;
  const n=++poEpoch,cursors=new Set();poLoad.disabled=true;pagesRead=false;
  poNotice.textContent='Loading Lightspeed purchase orders…';poOptions.clear();renderPoList();
  try{
   const loadNames=readReferences?.(['supplier']).then(refs=>{
    if(closed||n!==poEpoch)return;
    referenceNames.supplier=new Map(refs.supplier.map(x=>[x.id,x.name]));renderPoList();
   }).catch(()=>{});
   let cursor=null;
   do{
    const page=await readPoList(cursor);
    if(closed||n!==poEpoch||!purchase.d.open)return;
    for(const p of page.items)poOptions.set(p.poId,p);
    cursor=page.next;
    if(cursor&&cursors.has(cursor))throw Error('REPEATED_CURSOR');
    cursors.add(cursor);
   }while(cursor&&cursors.size<100);
   pagesRead=!cursor;renderPoList();
   poNotice.textContent=cursor?'Only the first 100 pages were loaded.':poOptions.size?'Select a purchase order to load its products.':'No purchase orders returned.';
   await loadNames;
  }catch{if(!closed&&n===poEpoch){renderPoList();poNotice.textContent=poOptions.size?'Some purchase orders could not be loaded.':'Purchase-order list unavailable.'}}
  finally{if(!closed&&n===poEpoch)poLoad.disabled=false}
 }
 async function openPo(id,next){
  if(!loadPo||!poOptions.has(id)||closed||loadingItems||poLoad.disabled)return;
  const n=++poEpoch,listVersion=listEpoch,offset=next?poOffset+20:0;
  selectedPo=id;loadingItems=true;pagePo=null;renderPoList();
  poNotice.textContent='Retrieving purchase-order products…';
  try{
   const r=await loadPo(id,offset,()=>!closed&&n===poEpoch&&listVersion===listEpoch&&purchase.d.open);
   if(closed||n!==poEpoch)return;
   poOffset=offset;pagePo=r.more?id:null;
   const detail=r.unresolved?' · '+r.unresolved+' could not be verified on this page. Select the PO again to retry from the first page.':'.';
   msg.textContent=r.added+' products added from '+supplierName(poOptions.get(id))+detail;
   poNotice.textContent=msg.textContent+(r.matched>r.added?' Some products were already in the list.':'');
   if(!r.more&&!r.unresolved&&r.matched)purchase.d.close();
  }catch(e){if(!closed&&n===poEpoch)poNotice.textContent=e.message==='PO_EMPTY'?'This purchase order contains no items.':e.message==='PO_CATALOG_CHANGED'?'The catalog revision changed. Clear the editing list before importing a newer revision.':'Could not load these purchase-order products. Select the order to try again.'}
  finally{if(!closed&&n===poEpoch){loadingItems=false;renderPoList()}}
 }
 poLoad.disabled=!connected||!readPoList;
 hydrate.disabled=prepare.disabled=bulkButton.disabled=!connected;
 function bindDetails(){
  const box=$('alphaDetails');if(!box)return;const rows=Array.from(box.children).filter(x=>x.classList?.contains('detail-row')&&x.querySelector('label'));if(!rows.length)return;
  const byLabel=new Map(rows.map(r=>[r.querySelector('label').textContent,r])),stored=detailOrders.get(model.slot())??[],order=[...stored.filter(k=>byLabel.has(k)),...[...byLabel.keys()].filter(k=>!stored.includes(k))];
  const first=rows[0],anchor=rows[rows.length-1].nextSibling;for(const k of order)box.insertBefore(byLabel.get(k),anchor);
  for(const [k,row] of byLabel){if(row.pmDetailGrip)continue;const grip=doc.createElement('button');grip.type='button';grip.className='pm-detail-grip';grip.textContent='≡';grip.setAttribute('aria-label','Reorder '+k+'; Alt up or down');grip.draggable=true;row.prepend(grip);row.pmDetailGrip=grip;
   const current=()=>!closed&&box.contains(row)&&model.slot()===activeProfile;
   const move=to=>{if(!current())return;const labels=Array.from(box.children).filter(x=>x.pmDetailGrip).map(x=>x.querySelector('label').textContent),at=labels.indexOf(k);if(at<0||to<0||to>=labels.length||at===to)return;labels.splice(at,1);labels.splice(to,0,k);detailOrders.set(model.slot(),labels);bindDetails()};
   grip.onkeydown=e=>{if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();const labels=Array.from(box.children).filter(x=>x.pmDetailGrip).map(x=>x.querySelector('label').textContent);move(labels.indexOf(k)+(e.key==='ArrowUp'?-1:1))}};
   grip.ondragstart=e=>{if(!current()||!e.dataTransfer){e.preventDefault();return}dragged={k,box,slot:model.slot()};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',k)};
   row.ondragover=e=>{if(dragged?.box===box&&dragged.slot===model.slot())e.preventDefault()};row.ondrop=e=>{if(dragged?.box!==box||dragged.slot!==model.slot())return;e.preventDefault();const labels=Array.from(box.children).filter(x=>x.pmDetailGrip).map(x=>x.querySelector('label').textContent),from=labels.indexOf(dragged.k),to=labels.indexOf(k);dragged=null;if(from<0||to<0||from===to)return;const [v]=labels.splice(from,1);labels.splice(to,0,v);detailOrders.set(model.slot(),labels);bindDetails()};grip.ondragend=()=>{dragged=null};
  }
 }
 const refreshGrid=arrangeProductGrid({root,model,top,columns,filters,bulkButton,reviewButton,issueLabel,selectVisible,hydrate,refButton,msg,lookupDialog:lookup,purchaseDialog:()=>{purchase.d.showModal();if(!pagesRead)refreshPo()},makeDialog,btn,put,connected,currentReview:()=>currentPlan&&planSignature===signature()?currentPlan:null,discardReview:()=>{currentPlan=null;planSignature=null}});
 function bindResize(){
  const head=root.querySelector('thead tr');
  for(const cell of head.children){
   if(cell.pmColumn===4){cell.classList.add('pm-select-cell');cell.textContent='';cell.setAttribute('aria-label','Select products');continue}
   if(cell.querySelector('.pm-resize'))continue;
   cell.classList.add('pm-resizable');
   const handle=put(cell,'span');handle.className='pm-resize';handle.title='Drag to resize column';
   handle.onclick=e=>e.stopPropagation();
   handle.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();e.stopPropagation();
    const start=e.clientX,width=cell.getBoundingClientRect().width,slot=model.slot();
    cell.draggable=false;handle.setPointerCapture(e.pointerId);
    const finish=()=>{handle.onpointermove=null;handle.onpointerup=null;handle.onlostpointercapture=null;model.applyWidths()};
    let next=width;
    handle.onpointermove=ev=>{next=Math.max(72,Math.min(360,Math.round(width+ev.clientX-start)));if(slot===model.slot())cell.style.width=cell.style.minWidth=cell.style.maxWidth=next+'px'};
    handle.onpointerup=()=>{if(slot===model.slot())model.resize(cell.pmColumn,Math.round(next));finish()};handle.onlostpointercapture=finish;
   };
  }
 }
 bindResize();
 return {matchesList(t,d,q){return !q||['name','sku','upc','description','brand','category','supplier','supplierCode','retail'].some(field=>String(displayValue({...t,...d},field)??'').toLowerCase().includes(q))},remember(ds){for(const d of ds)cache.set(key(d),d)},refreshGrid(){refreshGrid();model.summaryChanged?.()},bindDetails,loadGrid(){if(!connected||closed||!model.candidates().length)return;ensureNames();hydrate.onclick()},getPreparedReview(){return currentPlan&&planSignature===signature()?JSON.parse(JSON.stringify(currentPlan)):null},displayValue,sortRows(rows,detail){if(!sortField)return rows;const value=t=>displayValue({...t,...(detail&&key(detail)===key(t)?detail:cache.get(key(t)))},sortField);const scalar=x=>Array.isArray(x)?x.join(' · '):x;const cmp=(a,b)=>{if(a===undefined||a===null)return b===undefined||b===null?0:1;if(b===undefined||b===null)return -1;const av=scalar(a),bv=scalar(b),monetary=['retail','supplierCost'].includes(sortField),dec=x=>{const [w,f='']=String(x).split('.');return BigInt(w)*1000000n+BigInt(f.padEnd(6,'0'))};let n;if(monetary&&/^\d+(?:\.\d{1,6})?$/.test(av)&&/^\d+(?:\.\d{1,6})?$/.test(bv)){const x=dec(av),y=dec(bv);n=x===y?0:x>y?1:-1}else n=String(av).localeCompare(String(bv),undefined,{numeric:false,sensitivity:'base'});return sortAsc?n:-n};return [...rows].sort((a,b)=>cmp(value(a),value(b)))},bindSort(){bindResize();const fields=['name','productId','variantId','active',null,'sku','retail',null,'categoryId','brandId','identifiers',null,'description','tagIds','supplierId','upc','supplier','supplierCode','supplierCost','brand','category'];const head=root.querySelector('thead tr');for(const cell of Array.from(head?.children??[])){const f=fields[cell.pmColumn];if(!f)continue;const run=()=>{if(closed)return;if(sortField===f)sortAsc=!sortAsc;else{sortField=f;sortAsc=true}model.render()};cell.tabIndex=0;cell.setAttribute('aria-sort',sortField===f?(sortAsc?'ascending':'descending'):'none');cell.onclick=run;cell.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();run()}}}},hasReview:()=>!!currentPlan,reset(){listEpoch++;serial++;hydrateEpoch++;cache.clear();currentPlan=null;planSignature=null;hydrate.disabled=!connected;prepare.disabled=!connected;for(const d of [bulk.d,review.d])if(d.open)d.close()},filterRows(rows,detail){let unknown=0;const visible=rows.filter(t=>{const d=detail&&key(detail)===key(t)?detail:cache.get(key(t));const state=filter({...t,...d},rules,activeMode,displayValue);if(state===null)unknown++;if(issues.checked){const i=readValue({...t,...d},'issues');if(i===undefined)return false;}return state===true});return {visible,unknown}},rowDetail(t){return cache.get(key(t))??null},invalidateDetail(t){if(t)cache.set(key(t),t)},dispose(){closed=true;serial++;cache.clear();currentPlan=null;poEpoch++;poOptions.clear();for(const x of [columns,filters,bulk,review,custom])if(x.d.open)x.d.close()}};
}
export function patchPmReviewInterface(html,{hashStyle}={}){
 if(typeof hashStyle!=='function')throw Error('PM_REVIEW_STYLE_HASH_REQUIRED');
 const styleMatches=[...html.matchAll(/<style>([\s\S]*?)<\/style>/g)];if(styleMatches.length!==1)throw Error('PM_REVIEW_STYLE_SEAM_CHANGED');
 const oldStyleHash=hashStyle(styleMatches[0][1]);if(typeof oldStyleHash!=='string'||html.split(oldStyleHash).length!==2)throw Error('PM_REVIEW_STYLE_CSP_CHANGED');
 const replace=(from,to)=>{if(html.split(from).length!==2)throw Error('PM_REVIEW_SEAM_CHANGED '+from.slice(0,80));html=html.replace(from,()=>to)};
 const funcs=[arrangeProductGrid,filterPurchaseOrders,productNameProbes,searchPmMatches,buildPmGridDraft,pmDraftIntent,pmReviewValue,pmReviewFilter,pmPlanBulk,pmRevalidateReview,pmBuildCreateIntent,pmVerifiedReceipt,mountPmExpandedCreate,installPmReviewInterface].map(f=>f.toString()).join('\n');
 replace('const reader=(()=>{',funcs+'\nconst reader=(()=>{');
 const oldCols="['Product','Product ID','Variant','Active','Selection','Primary SKU','Retail','Wholesale','Category ID','Brand ID','Identifiers','Detail evidence','Description','Tag IDs','Supplier links']",newCols=oldCols.slice(0,-1)+",'UPC','Supplier','Supplier item code','Supplier cost','Brand','Category','On hand','Weight (lb)','Dimensions']";if(html.split(oldCols).length!==3)throw Error('PM_REVIEW_COLUMN_SEAM_CHANGED');html=html.split(oldCols).join(newCols);
 replace('<th>Supplier links</th></tr>','<th>Supplier links</th><th>UPC</th><th>Supplier</th><th>Supplier item code</th><th>Supplier cost</th><th>Brand</th><th>Category</th><th>On hand</th><th>Weight (lb)</th><th>Dimensions</th></tr>');
 replace('const fresh=()=>({order:[...indexes],hidden:[],widths:{}});','const fresh=()=>({order:[4,5,0,19,20,16,17,18,6,21,22,12,23,15,3,1,2,7,8,9,10,11,13,14],hidden:[1,2,3,7,8,9,10,11,13,14,15,16],widths:{0:240,5:115,19:130,20:145,17:125,18:105,6:105,15:135,12:260}});');
 replace('return Object.freeze({lookup,select,'," async function pmPoList(after=null){const epoch=generation,b=await read(path('purchase-orders',after===null?{}:{after}),epoch),d=b.data;if(!Array.isArray(d?.items)||d.items.length>100||d.items.some(p=>!id(p?.poId))||new Set(d.items.map(p=>p.poId)).size!==d.items.length||!(d.next===null||typeof d.next==='string'&&/^\\d{1,20}$/.test(d.next)))throw Error('INVALID_PO_LIST');return clone(d);}\n async function pmLoadPo(poId,offset=0){\n  clear();const epoch=generation;if(!id(poId)||!Number.isSafeInteger(offset)||offset<0||offset%20!==0)throw Error('INVALID_PO');\n  const b=await read(path('purchase-orders/'+poId,{}),epoch),p=b.data;if(p?.poId!==poId||!Array.isArray(p.lines)||p.lines.length>1000||p.lines.some(l=>!id(l?.productId)))throw Error('INVALID_PO');\n  const ids=[...new Set(p.lines.map(l=>l.productId))],page=ids.slice(offset,offset+20);if(!page.length)throw Error('PO_EMPTY');\n  const batch=await read(path('catalog/items',{ids:page.join(',')}),epoch);if(!Array.isArray(batch.data)||batch.data.some(x=>!page.includes(x.productId))||new Set(batch.data.map(x=>x.productId)).size!==batch.data.length)throw Error('INVALID_PO_ITEMS');\n  const results=[];let unresolved=0;\n  // Legacy consignment/product batch does not carry canonical variant identity.\n  // Use exact SKU lookup and require the returned canonical member to equal the\n  // PO product ID, never infer null variant or match by description alone.\n  for(let i=0;i<page.length;i+=4){\n   const slice=page.slice(i,i+4),group=await Promise.allSettled(slice.map(async productId=>{const item=batch.data.find(x=>x.productId===productId);const sku=item?.sku??p.lines.find(l=>l.productId===productId&&literal(l.sku))?.sku;if(!literal(sku))return null;\n    const lookup=await read(path('catalog/lookup',{kind:'SKU',value:sku}),epoch),r=candidates(lookup,'exact');if(lookup.revision!==b.revision)throw Error('STALE_REVISION');const matches=r.candidates.filter(x=>x.productId===productId);return matches.length===1?matches[0]:null}));\n   for(const t of group)if(t.status==='fulfilled'&&t.value)results.push(t.value);else unresolved++;\n  }\n  search={status:results.length?'CANDIDATES':'INCOMPLETE',complete:false,revision:b.revision,candidates:results};\n  return {result:clone(search),matched:results.length,unresolved,total:ids.length,more:offset+page.length<ids.length};\n }\n"+'return Object.freeze({lookup,select,pmPoList,pmLoadPo,');
 replace('disconnected=false,liveWrites}={})','disconnected=false,liveWrites,reviewGet}={})');
 replace('let epoch=0,searchGeneration=0,rowGeneration=0,detail=null,disposed=false,result=null,extraEpoch=0;','let epoch=0,searchGeneration=0,rowGeneration=0,detail=null,disposed=false,result=null,extraEpoch=0,pmReview=null;');
 replace('const clear=()=>{draggedColumn=null;','const clear=()=>{pmReview?.reset();draggedColumn=null;');
 replace('Search and explicitly select a product to load verified details. Unavailable fields are not inferred. Select a verified row and use Edit in a supported cell to stage a preview.','Search the catalog or choose a purchase order. Check products, prepare bulk rules and review exact changes.');
 replace("return search('exact');","return search(nodes.alphaNamespace.value?'exact':'name');");
 replace("const query=nodes.alphaQuery.value,namespace=nodes.alphaNamespace.value;clear();","const query=nodes.alphaQuery.value,namespace=nodes.alphaNamespace.value;if((pmReview?.hasReview()||workspace?.hasProposals())&&!doc.defaultView.confirm('Discard staged review and start a new search?'))return;clear();");
 replace('function show(d){detail=d;','function show(d){pmReview?.invalidateDetail(d);detail=d;');
 replace("text('label',k,row);text('span',v,row);if(liveWrites&&['Brand ID','Category ID'].includes(k))","text('label',k,row);text('span',v,row);if(liveWrites&&['Name','Primary SKU','Retail','Description'].includes(k))liveWrites.addEditor(row,d,({'Name':'name','Primary SKU':'sku','Retail':'retail','Description':'description'})[k],()=>!disposed&&detail===d,()=>choose(d));if(liveWrites&&['Brand ID','Category ID'].includes(k))");
 replace("syncAmount();if(extra)extra.alphaLoadReference.disabled=false;renderShelf();}","syncAmount();if(extra)extra.alphaLoadReference.disabled=false;renderShelf();pmReview?.bindDetails();}");
 replace("review.textContent='Review & create in Lightspeed';","const expanded=mountPmExpandedCreate({root,doc,review,creation,available,get,closed:()=>closed});review.textContent='Review & create in Lightspeed';");
 replace("const input=scannerProductIntent({name:name.value.trim(),sku:sku.value.trim(),retail:retail.value.trim()});","const input=expanded.build({name:name.value.trim(),sku:sku.value.trim(),retail:retail.value.trim()});");
 replace("name.value=sku.value=retail.value='';if(creation)","name.value=sku.value=retail.value='';expanded.clear();if(creation)");
 replace("let closed=false,busy=false,pending=null,storageOk=true,receiptButton=null;","let closed=false,busy=false,pending=null,pendingTarget=null,storageOk=true,receiptButton=null;");
 replace("try{pending=win.sessionStorage.getItem(key);if(pending!==null&&!uuid(pending))storageOk=false}catch{storageOk=false}","try{const raw=win.sessionStorage.getItem(key);if(raw!==null){if(uuid(raw))pending=raw;else{const v=JSON.parse(raw);if(!uuid(v?.requestId)||!(v.target===null||uuid(v.target)))throw Error();pending=v.requestId;pendingTarget=v.target;}}}catch{storageOk=false}");
 replace("function persist(v){try{if(v===null)win.sessionStorage.removeItem(key);else win.sessionStorage.setItem(key,v);pending=v;return true}catch","function persist(v,target=null){try{if(v===null)win.sessionStorage.removeItem(key);else win.sessionStorage.setItem(key,JSON.stringify({requestId:v,target}));pending=v;pendingTarget=target;return true}catch");
 replace("if(r.status===200&&b?.retryAllowed===false&&b.state==='verified'&&b.result?.requestId===id&&uuid(b.result.providerId)&&/^alpha2-[a-f0-9]{64}$/.test(b.result.revision??'')){","if(pmVerifiedReceipt(r,id,pendingTarget)){");
 replace("if(!persist(id)){sync();return}","if(!persist(id,q.operation==='product.create'?null:q.input.productId)){sync();return}");

 replace('  const sort=nodes.alphaSort.value;','  if(pmReview){const f=pmReview.filterRows(visible,detail);visible=f.visible;if(f.unknown)extra.alphaFilterStatus.textContent=f.unknown+\' candidate(s) have unknown filter fields. Load details.\';}\n  const sort=nodes.alphaSort.value;');
 replace("const d=detail?.productId===t.productId&&detail?.variantId===t.variantId&&detail?.revision===r.revision?detail:null;","const selectedDetail=detail?.productId===t.productId&&detail?.variantId===t.variantId&&detail?.revision===r.revision?detail:null;const d=selectedDetail??pmReview?.rowDetail(t)??null;");
 replace("if(d)row.className='selected';","if(selectedDetail)row.className='selected';");
 replace("if(d&&workspace)for(const [index,field]","if(selectedDetail&&workspace)for(const [index,field]");
 replace("   if(selectedDetail&&workspace)for(const [index,field]","   if(extra){const fmt=v=>v===undefined?'Not supplied':v===null?'None':Array.isArray(v)?v.join(' · '):String(v);for(const field of ['upc','supplier','supplierCode','supplierCost','brand','category'])text('td',d?fmt(pmReview?.displayValue(d,field)): 'Not loaded',row);for(const label of ['On hand','Weight','Dimensions']){const cell=text('td','—',row);cell.className='pm-unknown';cell.title=label+' unavailable in this catalog projection';}}\n   if(selectedDetail&&workspace)for(const [index,field]");
 replace('  visibleTargets=visible;nodes.alphaCount.textContent=', '  if(pmReview)visible=pmReview.sortRows(visible,detail);visibleTargets=visible;nodes.alphaCount.textContent=');
 replace('  applyColumns();renderBulk();\n }','  applyColumns();pmReview?.bindSort();renderBulk();\n }');
 replace(" return Object.freeze({clear,dispose(){disposed=true;", " if(workspace&&extended){pmReview=installPmReviewInterface({root,connected:!disconnected&&typeof reviewGet==='function',filter:pmReviewFilter,plan:pmPlanBulk,revalidate:pmRevalidateReview,validateIntent:pmMutationIntent,readValue:pmReviewValue,readReferences:!disconnected&&reviewGet?async(kinds=['brand','category','supplier'])=>{const out={};for(const [k,route] of [['brand','brands'],['category','categories'],['supplier','suppliers']].filter(([key])=>kinds.includes(key))){const r=await reviewGet('/api/hc/v1/'+route);if(r.status!==200||r.body?.version!=='hc.alpha.read/1'||r.body.readOnly!==true||!Array.isArray(r.body.data)||r.body.data.length>5000||r.body.data.some(x=>typeof x?.id!=='string'||typeof x.name!=='string')||new Set(r.body.data.map(x=>x.id)).size!==r.body.data.length)throw Error('INVALID_REFERENCES');out[k]=r.body.data;}return out}:undefined,findProducts:async(value,namespace)=>{const lookup=reader.createProductManagerReadConsumer({get:reviewGet});const found=await lookup.lookup({kind:namespace?'exact':'name',value,...(namespace?{namespace}:{})});return {...found,verify:t=>lookup.select(t)}},appendProducts,readPoList:!disconnected&&reviewGet?after=>reader.createProductManagerReadConsumer({get:reviewGet}).pmPoList(after):undefined,loadPo:!disconnected&&reviewGet?async(id,offset,current)=>{const p=await reader.createProductManagerReadConsumer({get:reviewGet}).pmLoadPo(id,offset);if(!current())throw Error('STALE_REQUEST');return {...p,added:appendProducts(p.result,[])} }:undefined,readDetail:async t=>{if(!reviewGet||disposed)throw Error('SESSION_REQUIRED');const readerOne=reader.createReviewedProductReadConsumer({get:reviewGet,target:{productId:t.productId,variantId:t.variantId}});try{return await readerOne.read()}finally{readerOne.dispose()}},model:{addLayout:()=>{try{const next=workspace.addLayout();const option=text('option',workspace.profiles()[next-1],extra.alphaLayout);option.value=String(next-1);extra.alphaLayout.value=String(next-1);extra.alphaLayout.dispatchEvent(new doc.defaultView.Event('change'));}catch(e){status(e.message)}},detail:()=>detail,canCreate:!!liveWrites,saveDraft:liveWrites?.submitReviewed,refreshTarget:t=>{if(detail&&detail.productId===t.productId&&detail.variantId===t.variantId)return choose(t);renderRows()},removeDraft:p=>{workspace.remove(p);const active=consumer?.review();if(active&&active.productId===p.productId&&active.variantId===p.variantId&&active.field===p.field)consumer.undo();renderRows();renderShelf()},revision:()=>result?.revision,resetWidths:()=>{workspace.resetWidths();renderLayout()},resize:(i,w)=>{workspace.width(i,w);applyColumns()},applyWidths:renderLayout,discardDrafts:()=>{workspace.list().forEach(p=>workspace.remove(p));workspace.discardBulk();consumer?.undo();syncAmount();renderRows();renderShelf()},selectVisible:on=>{if(on){extra.alphaBulkVisible.click();return}for(const t of visibleTargets)bulkTargets.delete(bulkKey(t));renderRows()},candidates:()=>result?.candidates??[],selected:()=>[...bulkTargets.values()],visible:()=>visibleTargets,drafts:()=>workspace.list(),slot:()=>workspace.slot(),render:renderRows}});}\n return Object.freeze({clear,dispose(){pmReview?.dispose();disposed=true;");
 replace('{extended:true,liveWrites,workspace:createWorkspace({buildLabelPrintRequest}),renderLabelPdf:', '{extended:true,liveWrites,reviewGet:protectedGet,workspace:createWorkspace({buildLabelPrintRequest}),renderLabelPdf:');
 replace("  reset(){Object.assign(current(),fresh());},","  resetWidths(){current().widths=fresh().widths;},\n  reset(){Object.assign(current(),fresh());},");
 replace("  extra.alphaBulkClear.disabled=locked||!bulkTargets.size;", "  extra.alphaBulkClear.disabled=locked||!bulkTargets.size;pmReview?.refreshGrid();");
 replace("b.onclick=()=>{if(!disposed&&searchId===searchGeneration", "cell.className='pm-select-cell';b.hidden=true;row.tabIndex=0;row.setAttribute('aria-label',t.name);const activate=e=>{if(e.target.closest('button,input,textarea,select,a')||row.classList.contains('selected'))return;b.click()};row.onclick=activate;row.onkeydown=e=>{if(e.target===row&&e.key==='Enter'){e.preventDefault();b.click()}};b.onclick=()=>{if(!disposed&&searchId===searchGeneration");
 replace("if(selectedDetail&&workspace)for(const [index,field]", "for(const c of row.children){if(['Not loaded','Not supplied','Unknown','Select to verify'].includes(c.textContent)){c.title=c.textContent;c.textContent='—';c.classList.add('pm-unknown')}}if(selectedDetail&&workspace)for(const [index,field]");
 replace("const money=v=>v===undefined?'Not supplied':v===null?'Unknown':`${v.currency} ${v.amount} (${v.basis})`;", "const money=v=>v===undefined?'Not supplied':v===null?'Unknown':(v.currency==='USD'?'$':v.currency+' ')+v.amount;");
 replace("liveWrites.addEditor(cell,d,field,current,()=>choose(d));return;", "if(['name','sku','retail','description'].includes(field)){try{const original=field==='retail'?d.retail?.amount:d[field];const sample=field==='retail'?(Number(original)===0?'1':'0'):(original==='test'?'other':'test');pmMutationIntent(d,field,sample);}catch{return;}if(workspace.bulk())return;}else if(!editable(d,field)){liveWrites.addEditor(cell,d,field,current,()=>choose(d));const button=cell.querySelector('button');if(button){button.className='pm-edit';button.textContent='✎';button.setAttribute('aria-label','Edit '+field);cell.ondblclick=()=>button.click()}return;}");
 replace("edit.onclick=()=>{\n   if(!current()", "edit.className='pm-edit';edit.textContent='✎';cell.ondblclick=()=>edit.click();edit.onclick=()=>{\n   if(!current()");
 replace("Product Manager | Hobby Corner — disconnected shell","Product Manager | Hobby Corner");
 replace("Product details will appear after authorized product retrieval. No records are loaded.","Select a product to view its details.");
 replace("Not connected — no catalog requested.","Sign in to search products.");
 replace("Verified selection — preview only.","Product selected.");
 replace("0:240,5:115,19:130,20:145,17:125,18:105,6:105,15:135,12:260","0:188,5:98,19:94,20:105,17:110,18:86,6:82,15:108,12:150,21:72,22:78,23:108");
 replace("renderRows();}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}}\n\n const bulkKey", "renderRows();pmReview?.loadGrid();}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}}\n\n const bulkKey");
 replace("return {addEditor,addReference,addSupplier,addCodes,mountCreate,", "return {submitReviewed:submit,addEditor,addReference,addSupplier,addCodes,mountCreate,");
 replace("if(!stageValue(field,input.value)&&live())","if(!(liveWrites&&['name','sku','retail','description'].includes(field)?stageVerifiedCell(d,field,input.value):stageValue(field,input.value))&&live())");
 replace(" function stageValue(field,value){",` function stageVerifiedCell(d,field,value){
  try{workspace.stage(buildPmGridDraft(d,field,value,pmMutationIntent));renderShelf();renderRows();status('Change staged for review.');return true;}
  catch(e){status(e.message);return false;}
 }
 function stageValue(field,value){`);
 replace("nodes.alphaActiveOnly.checked||t.active===true","nodes.alphaActiveOnly.checked||t.active!==false");
 replace("  layout:()=>clone(current()),","  addLayout(){if(profiles.length>=50)throw Error('Maximum 50 layouts for this session');return profiles.push({name:'Layout '+profiles.length,...fresh()});},\n  layout:()=>clone(current()),");
 replace("lookup,select,pmPoList,pmLoadPo,references","lookup,select,pmPoList,pmLoadPo,references,admitResults(next){search=next;}");
 replace(" function renderRows(){",` function appendProducts(incoming,verified){
  if(disposed||!incoming.candidates.length)return 0;
  if(result&&result.revision!==incoming.revision)throw Error('PO_CATALOG_CHANGED');
  const members=new Map((result?.candidates??[]).map(t=>[bulkKey(t),t])),before=members.size;
  for(const t of incoming.candidates)members.set(bulkKey(t),t);
  result={revision:incoming.revision,status:'CANDIDATES',complete:false,candidates:[...members.values()]};
  consumer.admitResults(result);
  pmReview?.remember(verified);renderRows();pmReview?.loadGrid();return members.size-before;
 }
 function renderRows(){`);
 replace("[t.name,t.productId,t.variantId??''].some(v=>v.toLowerCase().includes(q))","(pmReview?pmReview.matchesList(t,detail?.productId===t.productId&&detail?.variantId===t.variantId?detail:pmReview.rowDetail(t),q):t.name.toLowerCase().includes(q))");
 const css='.hc-pm .pm-review-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;width:100%}.hc-pm .pm-review-modal{width:min(850px,92vw);max-height:85vh;padding:0;border:1px solid #cbd5e1;border-radius:10px;background:white;color:#243244}.hc-pm .pm-review-modal::backdrop{background:rgba(25,43,60,.48)}.hc-pm .pm-review-modal-head{display:flex;align-items:center;justify-content:space-between;padding:16px;border-bottom:1px solid #dce3ea}.hc-pm .pm-review-modal-body{padding:16px;overflow:auto;display:grid;gap:10px}.hc-pm .pm-capability-note{background:#fff7e4;border:1px solid #f1d9a0;border-radius:6px;padding:10px;color:#795a24}.hc-pm .pm-picture-slot{border:1px solid #d1d9e5;border-radius:8px;padding:9px;margin:10px 0}.hc-pm .pm-picture-preview{height:115px;display:grid;place-items:center;background:#f4f6f8;border-radius:5px;margin:8px 0;color:#788596}.hc-pm .pm-picture-slot button{font-size:11px;margin-right:4px}.hc-pm .pm-detail-grip{padding:2px 4px;font-size:12px;cursor:grab;color:#58799b}.hc-pm .pm-create-fields{display:grid;gap:7px;margin:8px 0}.hc-pm .pm-create-fields label{display:grid;grid-template-columns:minmax(100px,1fr) minmax(100px,1fr);align-items:center;gap:6px}.hc-pm .pm-create-fields input,.hc-pm .pm-create-fields select,.hc-pm .pm-create-fields textarea{min-width:0;width:100%}.hc-pm .pm-create-codes .pm-rule{grid-template-columns:90px minmax(80px,1fr) auto}.hc-pm #alphaDetails .detail-row{grid-template-columns:auto minmax(90px,1fr) minmax(90px,1fr);align-items:center}.hc-pm #alphaDetails .detail-row button:not(.pm-detail-grip){grid-column:2/-1;justify-self:end}.hc-pm .pm-review-toolbar span[role=status]{font-size:12px;color:#526276}.hc-pm .pm-rule{display:grid;grid-template-columns:1fr 1fr 1fr auto;gap:8px;margin:6px 0}.hc-pm [hidden]{display:none!important}.hc-pm .workspace{align-items:start}.hc-pm .table-wrap{overflow:auto}.hc-pm aside{max-height:calc(100vh - 180px);overflow:auto}.hc-pm .pm-review-modal #alphaColumns{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px}.hc-pm .pm-review-modal #alphaColumns label{background:#f4f6fa;padding:8px;border-radius:6px}.hc-pm .pm-review-modal table{width:100%;border-collapse:collapse}.hc-pm .pm-review-modal td,.hc-pm .pm-review-modal th{padding:8px;text-align:left;border-bottom:1px solid #ddd}@media(max-width:700px){.hc-pm .pm-rule{grid-template-columns:1fr}.hc-pm aside{max-height:none}}';
 replace('</style>',css+workspaceCss+'</style>');
 const newStyleHash=hashStyle([...html.matchAll(/<style>([\s\S]*?)<\/style>/g)][0][1]);if(typeof newStyleHash!=='string'||newStyleHash===oldStyleHash)throw Error('PM_REVIEW_STYLE_HASH_UNCHANGED');replace(oldStyleHash,newStyleHash);

 return html;
}
