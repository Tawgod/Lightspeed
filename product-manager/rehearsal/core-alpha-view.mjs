// Feature-local DOM binding. No network, session issuer, or writer.
// A commissioned host must inject the approved Core consumer and clear on session change.
export function bindCoreAlphaView(root,consumer,{extended=false,workspace=null,renderLabelPdf,disconnected=false}={}){
 if(disconnected&&(consumer!==null||!extended||!workspace||renderLabelPdf!==undefined))throw Error('DATA_FREE_SHELL_REQUIRED');
 if(!disconnected&&!consumer)throw Error('PROTECTED_CONSUMER_REQUIRED');
 const el=id=>{const x=root.querySelector('#'+id);if(!x)throw Error('Missing view element '+id);return x;};
 const doc=root.ownerDocument;const nodes=Object.fromEntries(['alphaQuery','alphaExact','alphaName','alphaStatus','alphaRows','alphaDetails','alphaField','alphaAmount','alphaStage','alphaUndo','alphaReview','alphaClear','alphaNamespace','alphaFilter','alphaSort','alphaActiveOnly','alphaCount'].map(id=>[id,el(id)]));
 const extra=extended?Object.fromEntries(['alphaReferenceKind','alphaLoadReference','alphaReferenceResult','alphaRevalidate','alphaWriteStatus','alphaColumns',...(workspace?['alphaLayout','alphaLayoutName','alphaRenameLayout','alphaResetLayout','alphaLayoutStatus','alphaShelf','alphaRevalidateShelf','alphaShelfStatus','alphaLabelQty','alphaLabelRow','alphaLabelCol','alphaPrepareLabels','alphaQueueLabel','alphaLabelQueue','alphaPrepareLabelBatch','alphaRenderLabelBatch','alphaPdfLink','alphaLabelPreview','alphaCodeAction','alphaCodeKind','alphaCodeExisting','alphaCodeValue','alphaCodeStage','alphaCodeStatus','alphaCodeChoices','alphaEditPopup','alphaEditDialog','alphaEditDialogTitle','alphaEditDialogFields','alphaEditDialogClose','alphaCreateName','alphaCreateSku','alphaCreateRetail','alphaCreatePreview','alphaCreateDiscard','alphaCreateStatus','alphaBulkCount','alphaBulkVisible','alphaBulkClear','alphaBulkField','alphaBulkValue','alphaBulkPrepare','alphaBulkRecheck','alphaBulkDiscard','alphaBulkStatus','alphaBulkReview','alphaFilterField1','alphaFilterOp1','alphaFilterValue1','alphaFilterField2','alphaFilterOp2','alphaFilterValue2','alphaFilterCombine','alphaCheckedOnly','alphaFilterReset','alphaFilterStatus','alphaDescription']:[])].map(id=>[id,el(id)])):null;
 let epoch=0,searchGeneration=0,rowGeneration=0,detail=null,disposed=false,result=null,extraEpoch=0;
 const hiddenColumns=new Set();const columnLabels=['Product','Product ID','Variant','Active','Selection','Primary SKU','Retail','Wholesale','Category ID','Brand ID','Identifiers','Detail evidence','Description','Tag IDs','Supplier links'];
 let draggedColumn=null,visibleTargets=[];const bulkTargets=new Map();
 let busy=false,shelfGeneration=0,pdfUrl=null,pdfEpoch=0,popupGeneration=0;const layoutControls=[];
 const urls=doc?.defaultView?.URL;
 const rendererAvailable=typeof renderLabelPdf==='function'&&typeof urls?.createObjectURL==='function'&&typeof urls?.revokeObjectURL==='function';
 function clearPdf(){pdfEpoch++;if(pdfUrl){urls.revokeObjectURL(pdfUrl);pdfUrl=null;}if(extra&&workspace)extra.alphaPdfLink.replaceChildren();}

 function applyColumns(){if(!extra)return;const layout=workspace?.layout();const apply=row=>{const cells=Array.from(row.children);if(!cells.length)return;cells.forEach((cell,i)=>{if(cell.pmColumn===undefined)cell.pmColumn=i;const j=cell.pmColumn;cell.hidden=layout?layout.hidden.includes(j):hiddenColumns.has(j);if(cell.style&&layout){const w=layout.widths[j];cell.style.width=w?`${w}px`:'';cell.style.minWidth=w?`${w}px`:'';cell.style.maxWidth=w?`${w}px`:'';}});if(layout&&cells.length===columnLabels.length){const ordered=layout.order.map(j=>cells.find(c=>c.pmColumn===j));if(ordered.some((c,i)=>c!==cells[i])){row.replaceChildren();for(const cell of ordered)row.append(cell);}}};for(const row of nodes.alphaRows.children)apply(row);const head=root.querySelector('thead tr');if(head){apply(head);bindColumnDrag(head);}}
 // Keep pointer rearrangement local to this mount and active layout. The existing
 // keyboard column controls remain available; no data retrieval or write occurs.
 function bindColumnDrag(head){
  if(!workspace)return;
  const current=cell=>!disposed&&root.querySelector('thead tr')===head&&Array.from(head.children).includes(cell)&&!cell.hidden;
  for(const cell of Array.from(head.children)){
   const column=cell.pmColumn, movable=column!==0&&column!==4&&columnLabels[column]!==undefined;
   const admitted=()=>draggedColumn&&draggedColumn.head===head&&draggedColumn.slot===workspace.slot()&&current(draggedColumn.cell)&&current(cell);
   cell.draggable=movable;
   if(movable)cell.title='Drag to reorder; keyboard controls are in Columns';
   cell.ondragstart=e=>{draggedColumn=null;if(!movable||!current(cell)||!e.dataTransfer){e.preventDefault();return;}draggedColumn={head,cell,column,slot:workspace.slot()};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(column));};
   cell.ondragover=e=>{if(!admitted())return;e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect='move';};
   cell.ondrop=e=>{if(!admitted())return;e.preventDefault();const from=draggedColumn.column;draggedColumn=null;const order=workspace.layout().order,at=order.indexOf(from),to=order.indexOf(column);if(at<0||to<0||at===to)return;const step=to>at?1:-1;for(let i=at;i!==to;i+=step)workspace.move(from,step);applyColumns();extra.alphaLayoutStatus.textContent='Column moved in this layout.';};
   cell.ondragend=()=>{if(draggedColumn?.cell===cell)draggedColumn=null;};
  }
 }
 function detachColumnDrag(){
  draggedColumn=null;
  if(!workspace)return;
  const head=root.querySelector('thead tr');
  for(const cell of Array.from(head?.children??[])){cell.ondragstart=cell.ondragover=cell.ondrop=cell.ondragend=null;cell.draggable=false;}
 }
 function closeEditor(){
  if(!workspace)return;popupGeneration++;
  const dialog=extra.alphaEditDialog;
  if(dialog.open&&typeof dialog.close==='function')dialog.close();
  extra.alphaEditDialogFields.replaceChildren();extra.alphaEditDialogTitle.textContent='Edit verified product';
 }
 function openEditor(){
  if(disposed||disconnected||busy||!detail?.complete||workspace.bulk()||extra.alphaEditPopup.disabled)return;
  const dialog=extra.alphaEditDialog;if(typeof dialog.showModal!=='function')return;
  closeEditor();const d=detail,serial=++popupGeneration;
  const live=()=>!disposed&&!busy&&detail===d&&serial===popupGeneration&&dialog.open&&!workspace.bulk();
  extra.alphaEditDialogTitle.textContent='Edit '+(d.name??d.productId)+' · '+d.productId+' / '+(d.variantId??'nonvariant');
  const host=extra.alphaEditDialogFields;
  for(const [field,label] of [['name','Product name'],['sku','Primary SKU'],['retail','Retail'],['wholesale','Wholesale / cost'],['description','Description']]){
   const row=text('div','',host);row.className='pm-dialog-field';text('strong',label,row);
   text('span','Saved: '+formatProposal(d[field]),row);
   const prior=stagedField(d,field),input=text(field==='description'?'textarea':'input','',row);if(field!=='description')input.type='text';input.inputMode=['retail','wholesale'].includes(field)?'decimal':'text';input.value=fieldInput(field,prior?.proposed??d[field]);input.setAttribute?.('aria-label',label+' proposal');
   const stageButton=text('button','Stage preview',row);stageButton.type='button';
   const message=text('p',prior?'Staged preview, not saved.':'',row);message.setAttribute?.('role','status');
   input.disabled=stageButton.disabled=!editable(d,field);
   if(input.disabled)message.textContent='Unavailable for this product or field.';
   const submit=()=>{if(!live()||input.disabled)return;
    nodes.alphaField.value=field;syncAmount();if(field==='description')extra.alphaDescription.value=input.value;else nodes.alphaAmount.value=input.value;
    if(stageValue(field,input.value)){message.textContent='Staged preview — review before execution.';input.removeAttribute?.('aria-invalid');}
    else if(live()){message.textContent=nodes.alphaStatus.textContent;input.setAttribute?.('aria-invalid','true');input.focus?.();}
   };
   stageButton.onclick=submit;input.oninput=()=>{if(live()){message.textContent='Unstaged input';input.removeAttribute?.('aria-invalid');}};
   input.onkeydown=e=>{if(!live()||e.isComposing)return;if(e.key==='Enter'&&(field!=='description'||e.ctrlKey||e.metaKey)){e.preventDefault();submit();}else if(e.key==='Escape'){e.preventDefault();closeEditor();extra.alphaEditPopup.focus?.();}};
  }
  text('p','Category, supplier, tags, custom fields and identifiers use the verified reference and identifier sections. Unsupported shared effects remain previews or unavailable.',host);
  dialog.showModal();
 }
 function renderIdentifierChoices(shelf){
  const box=extra.alphaCodeChoices;box.replaceChildren();
  if(!detail?.complete||!Array.isArray(detail.identifiers)){text('p','Select a product with a complete identifier collection.',box);return;}
  const t=detail,p=workspace.list().find(x=>x.productId===t.productId&&x.variantId===t.variantId&&x.field==='identifiers');
  const codes=p?.proposed??t.identifiers;
  text('p',p?'Staged identifier collection (not saved)':'Saved identifier collection',box);
  if(!codes.length)text('p','No codes in this collection. Use Add to stage one.',box);
  for(const code of codes){
   const line=text('div','',box);text('span',code.kind+': '+code.value+' ',line);
   if(!['CUSTOM','UPC','EAN','ISBN'].includes(code.kind))continue;
   const unique=codes.filter(c=>c.kind===code.kind&&c.value===code.value).length===1;
   for(const [action,label] of [['replace','Edit'],['remove','Remove']]){
    const b=text('button',label,line);b.type='button';b.disabled=busy||!!workspace.bulk()||!unique;
    b.onclick=()=>{if(disposed||busy||shelf!==shelfGeneration||detail!==t||b.disabled)return;extra.alphaCodeAction.value=action;extra.alphaCodeKind.value=code.kind;extra.alphaCodeExisting.value=code.value;extra.alphaCodeValue.value='';extra.alphaCodeStatus.textContent='Exact code selected. '+(action==='replace'?'Enter replacement and stage.':'Stage removal to review.');if(action==='replace')extra.alphaCodeValue.focus?.();};
   }
  }
 }
 function renderShelf(){if(!workspace)return;clearPdf();const shelf=shelfGeneration+=1;extra.alphaEditPopup.disabled=disconnected||busy||!detail?.complete||!!workspace.bulk()||typeof extra.alphaEditDialog.showModal!=='function';renderIdentifierChoices(shelf);extra.alphaLabelPreview.textContent=workspace.labelsAvailable?'Select a verified product with no staged previews.':'Shared Avery adapter unavailable.';extra.alphaPrepareLabels.disabled=!workspace.labelsAvailable||!detail||busy||workspace.hasProposals();extra.alphaCodeStage.disabled=busy||!!workspace.bulk()||!detail?.complete||!Array.isArray(detail?.identifiers);extra.alphaQueueLabel.disabled=extra.alphaPrepareLabels.disabled;const labels=workspace.labelList();extra.alphaPrepareLabelBatch.disabled=busy||!workspace.labelsAvailable||!labels.length||workspace.hasProposals();extra.alphaRenderLabelBatch.disabled=!rendererAvailable||extra.alphaPrepareLabelBatch.disabled;extra.alphaPdfLink.textContent=rendererAvailable?'':'Approved PDF renderer unavailable.';extra.alphaLabelQueue.replaceChildren();text('p',`${labels.length} selected label product(s)`,extra.alphaLabelQueue);for(const t of labels){const row=text('div','',extra.alphaLabelQueue);text('span',`${t.name} · ${t.productId}/${t.variantId??'nonvariant'} · ${t.quantity} labels`,row);const b=text('button','Remove',row);b.type='button';b.disabled=busy;b.onclick=()=>{if(disposed||busy||shelf!==shelfGeneration)return;workspace.removeLabel(t);renderShelf();};}extra.alphaShelf.replaceChildren();const entries=workspace.list();extra.alphaRevalidateShelf.disabled=busy||!entries.length;extra.alphaShelfStatus.textContent='';text('p',`${entries.length} individual preview(s) — execution disabled`,extra.alphaShelf);for(const p of entries){const row=text('div','',extra.alphaShelf);row.className='detail-row';text('span',`${p.productId} / ${p.variantId??'nonvariant'} · ${p.field}: ${p.field==='identifiers'?`${p.operations.map(op=>`${op.action} ${op.kind} ${op.existing??''} → ${op.value??'(remove)'}`).join(' · ')} (global duplicate check unverified)`:formatProposal(p.original)+' → '+formatProposal(p.proposed)}`,row);const b=text('button','Remove',row);b.type='button';b.disabled=busy;b.onclick=()=>{if(disposed||busy||shelf!==shelfGeneration)return;workspace.remove(p);const active=consumer.review();if(active&&active.productId===p.productId&&active.variantId===p.variantId&&active.field===p.field){consumer.undo();nodes.alphaReview.textContent='';nodes.alphaUndo.disabled=true;extra.alphaRevalidate.disabled=true;syncAmount();}renderShelf();renderRows();};}}
 function renderLayout(){if(!workspace)return;draggedColumn=null;const l=workspace.layout();extra.alphaLayout.replaceChildren();workspace.profiles().forEach((name,i)=>{const option=text('option',name,extra.alphaLayout);option.value=String(i);});extra.alphaLayout.value=String(workspace.slot());extra.alphaLayoutName.value=l.name;for(const {i,cb,width} of layoutControls){cb.checked=!l.hidden.includes(i);width.value=String(l.widths[i]??'');}applyColumns();}
 function resetExtra(){extraEpoch++;if(extra){extra.alphaReferenceResult.replaceChildren();extra.alphaLoadReference.disabled=!detail;extra.alphaRevalidate.disabled=true;}}
 const allowedNamespaces=new Set(['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','ALIAS','CUSTOM','ITF','JAN']);
 const status=s=>nodes.alphaStatus.textContent=s;
 const clearDetails=()=>{closeEditor();detail=null;if(workspace){extra.alphaCodeExisting.value='';extra.alphaCodeValue.value='';extra.alphaCodeStatus.textContent='';}nodes.alphaDetails.textContent='Select an explicitly verified product.';nodes.alphaReview.textContent='';nodes.alphaAmount.value='';if(workspace)extra.alphaDescription.value='';nodes.alphaStage.disabled=true;nodes.alphaUndo.disabled=true;resetExtra();renderShelf();};
 const clear=()=>{draggedColumn=null;epoch++;searchGeneration++;rowGeneration++;busy=false;bulkTargets.clear();visibleTargets=[];workspace?.clear();if(workspace){for(const k of ['alphaCreateName','alphaCreateSku','alphaCreateRetail'])extra[k].value='';extra.alphaCreateStatus.textContent='';extra.alphaBulkValue.value='';extra.alphaBulkStatus.textContent='';extra.alphaFilterStatus.textContent='';extra.alphaCheckedOnly.checked=false;}consumer?.clear();result=null;nodes.alphaRows.replaceChildren();nodes.alphaCount.textContent='';clearDetails();renderShelf();renderBulk();status(disconnected?'Not connected — no catalog requested.':'No product selected.');if(disconnected){nodes.alphaDetails.textContent='Product details will appear after authorized product retrieval. No records are loaded.';nodes.alphaCount.textContent='Catalog not loaded';extra.alphaWriteStatus.textContent='Security, Core API and shared writer are not connected. No product changes can be saved.';extra.alphaReferenceResult.textContent='Reference data not connected.';extra.alphaLabelPreview.textContent='Avery renderer and verified product data not connected.';extra.alphaPdfLink.textContent='PDF output unavailable.';extra.alphaCreateStatus.textContent='Creation requires current employee authorization and the shared writer.';}};
 const error=e=>({DENIED:'Access denied or session no longer valid.',SESSION_REQUIRED:'Shared sign-in required.',STALE_REVISION:'Product revision changed. Search again.',STALE_REQUEST:'Request superseded.',INVALID_QUERY:'Enter a nonblank identifier or name.',PREVIEW_NOT_AVAILABLE:'Use a nonnegative amount with up to two decimals; verified complete price required.',FIELD_PREVIEW_NOT_AVAILABLE:'A complete selected nonvariant candidate with an observed original is required.',INVALID_DESCRIPTION:'Description must be at most 16,384 characters with no unsupported control characters.',CATEGORY_REFERENCE_REQUIRED:'Load complete current categories and choose an exact category reference.',INVALID_BULK_PREVIEW:'Choose 1–20 explicit products, a price field and a valid nonnegative amount; discard conflicting proposals first.',MIXED_PRICE_BASIS:'Selected products have different currency or price basis; prepare separate reviews.',EXPLICIT_CANDIDATE_REQUIRED:'Select exact current product candidates again.',NO_CHANGE:'Value is unchanged; any earlier staged preview is retained.',UNSUPPORTED_MONEY_PRECISION:'Saved money precision is not supported by this editor.',PDF_INVALID:'The shared renderer did not return a valid bounded PDF response. Re-select labels to try again.',STANDALONE_TEXT_REQUIRED:'A complete nonvariant candidate and literal original/new text are required; shared standalone proof still pending.'}[e?.message]||'Product data unavailable or invalid. Search again.');
 const text=(tag,value,parent)=>{const x=doc.createElement(tag);x.textContent=String(value);parent.append(x);return x;};
 const value=v=>v===undefined?'Not supplied':v===null?'Unknown':String(v);
 const money=v=>v===undefined?'Not supplied':v===null?'Unknown':`${v.currency} ${v.amount} (${v.basis})`;
 const formatProposal=v=>typeof v==='string'?v:money(v);
 function show(d){detail=d;nodes.alphaDetails.replaceChildren();for(const [k,v] of [['Name',value(d.name)],['Primary SKU',value(d.sku)],['Product ID',d.productId],['Variant ID',d.variantId===null?'Verified nonvariant':d.variantId],['Revision',d.revision],['Observed at',d.observedAt],['Coverage',d.complete?'Complete envelope':'Incomplete envelope'],['Retail',money(d.retail)],['Wholesale',money(d.wholesale)],['Category ID',value(d.categoryId)],['Brand ID',value(d.brandId)],['Description',value(d.description)],['Tag IDs',d.tagIds===undefined?'Not supplied':d.tagIds.join(', ')||'None returned']]){const row=text('div','',nodes.alphaDetails);row.className='detail-row';text('label',k,row);text('span',v,row);}
 text('h3','Product identifiers (read only)',nodes.alphaDetails);if(d.identifiers===undefined)text('p','Not supplied',nodes.alphaDetails);else if(!d.identifiers.length)text('p','No codes in returned projection',nodes.alphaDetails);else for(const c of d.identifiers)text('p',`${c.kind}: ${c.value}`,nodes.alphaDetails);
 text('h3','Supplier links',nodes.alphaDetails);if(d.supplierLinks===undefined)text('p','Not supplied',nodes.alphaDetails);else if(!d.supplierLinks.length)text('p','No supplier links in returned projection',nodes.alphaDetails);else for(const s of d.supplierLinks)text('p',`${s.supplierId} · ${value(s.supplierCode)} · ${money(s.cost)}`,nodes.alphaDetails);
 syncAmount();if(extra)extra.alphaLoadReference.disabled=false;renderShelf();}
 function stagedField(d,field){return workspace?.list().find(p=>p.productId===d?.productId&&p.variantId===d?.variantId&&p.revision===d?.revision&&p.field===field);}
 function fieldInput(field,value){return ['name','sku','description','categoryId'].includes(field)?(value??''):(value?.amount??'');}
 function editable(d,field){const m=d?.[field];return !workspace?.bulk()&&!!d?.complete&&(['description','categoryId'].includes(field)?!!workspace&&d.variantId===null&&typeof m==='string':!!m&&(['name','sku'].includes(field)?d.variantId===null:['retail','wholesale'].includes(field)));}
 function syncAmount(){const field=nodes.alphaField.value,m=detail?.[field],input=fieldInput(field,stagedField(detail,field)?.proposed??m);nodes.alphaAmount.value=input;nodes.alphaAmount.inputMode=['name','sku','categoryId'].includes(field)?'text':'decimal';nodes.alphaStage.disabled=!editable(detail,field)||field==='categoryId';
  if(workspace){const multiline=field==='description';nodes.alphaAmount.hidden=multiline;nodes.alphaAmount.disabled=field==='categoryId';extra.alphaDescription.hidden=!multiline;extra.alphaDescription.value=multiline?input:'';}
 }
 // Only the explicitly selected current projection may be edited. No implicit
 // selection, reads, writes, or application of a proposal on blur.
 function inlineCell(cell,d,field,generation){
  if(!workspace||!editable(d,field))return;
  const current=()=>!disposed&&!busy&&generation===rowGeneration&&detail===d&&!cell.hidden;
  const label=field==='sku'?'Primary SKU':field==='retail'?'Retail':field==='wholesale'?'Wholesale':field==='description'?'Description':'Name';
  const prior=stagedField(d,field);
  if(prior){const mark=text('small','Staged preview: '+formatProposal(prior.proposed),cell);mark.className='pm-staged-value';}
  const edit=text('button','Edit',cell);edit.type='button';edit.setAttribute?.('aria-label','Edit '+label+' for selected product');
  edit.onclick=()=>{
   if(!current()||!Array.from(cell.children).includes(edit))return;
   cell.replaceChildren();const input=text(field==='description'?'textarea':'input','',cell);if(field!=='description')input.type='text';input.inputMode=['name','sku','description'].includes(field)?'text':'decimal';input.value=fieldInput(field,prior?.proposed??d[field]);input.setAttribute?.('aria-label',label+' proposal');
   const save=text('button','Stage',cell),cancel=text('button','Cancel',cell),message=text('span','',cell);save.type=cancel.type='button';message.setAttribute?.('role','status');
   const live=()=>current()&&Array.from(cell.children).includes(input);
   const submit=()=>{if(!live())return;nodes.alphaField.value=field;syncAmount();if(field==='description')extra.alphaDescription.value=input.value;else nodes.alphaAmount.value=input.value;nodes.alphaStage.disabled=false;if(!stageValue(field,input.value)&&live()){message.textContent=nodes.alphaStatus.textContent;input.setAttribute?.('aria-invalid','true');input.focus?.();}};
   const discard=()=>{if(!live())return;syncAmount();renderRows();status('Uncommitted input cancelled.');};
   save.onclick=submit;cancel.onclick=discard;input.oninput=()=>{message.textContent='';input.removeAttribute?.('aria-invalid');};
   input.onkeydown=e=>{if(!live()||e.isComposing)return;if(e.key==='Enter'&&(field!=='description'||e.ctrlKey||e.metaKey)){e.preventDefault();submit();}else if(e.key==='Escape'){e.preventDefault();discard();}};
   input.focus?.();input.select?.();
  };
 }
 async function choose(t){busy=false;renderShelf();const n=++epoch;clearDetails();renderRows();status('Verifying product selection…');try{const d=await consumer.select(t);if(disposed||n!==epoch)return;if(d.productId!==t.productId||d.variantId!==t.variantId||d.revision!==result?.revision)throw Error('TARGET_MISMATCH');show(d);renderRows();status('Verified selection — preview only.');}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}}
 function renderRows(){
  const rendered=++rowGeneration;nodes.alphaRows.replaceChildren();visibleTargets=[];if(!result){nodes.alphaCount.textContent=disconnected?'Catalog not loaded':'';if(workspace)extra.alphaFilterStatus.textContent='';renderBulk();return;}
  const r=result,searchId=searchGeneration,q=nodes.alphaFilter.value.toLowerCase();
  let visible=r.candidates.filter(t=>(!nodes.alphaActiveOnly.checked||t.active===true)&&[t.name,t.productId,t.variantId??''].some(v=>v.toLowerCase().includes(q)));
  if(workspace){
   if(extra.alphaCheckedOnly.checked)visible=visible.filter(t=>bulkTargets.has(bulkKey(t)));
   const rules=[1,2].map(i=>({field:extra['alphaFilterField'+i].value||'',op:extra['alphaFilterOp'+i].value||'contains',value:extra['alphaFilterValue'+i].value}));
   try{const filtered=workspace.filterCandidates(visible,detail?.revision===r.revision?detail:null,{rules,combine:extra.alphaFilterCombine.value||'and'});visible=filtered.matched;extra.alphaFilterStatus.textContent=filtered.unknownCount?filtered.unknownCount+' candidate(s) excluded because required fields are not verified. Clear detail filters to select other products.':'';}
   catch{visible=[];extra.alphaFilterStatus.textContent='Invalid filter. Choose a field and value; greater/less require a valid price. Clear filters to show candidates.';}
  }
  const sort=nodes.alphaSort.value;
  if(sort==='nameAsc'||sort==='nameDesc')visible.sort((a,b)=>(sort==='nameDesc'?-1:1)*a.name.localeCompare(b.name));
  if(sort==='idAsc')visible.sort((a,b)=>a.productId.localeCompare(b.productId));
  visibleTargets=visible;nodes.alphaCount.textContent=`${visible.length} of ${r.candidates.length} returned candidates${r.complete?'':' (incomplete evidence)'}`;
  for(const t of visible){
   const row=text('tr','',nodes.alphaRows);
   // Search candidates are not detail records. Only the currently verified exact pair may
   // show its on-demand projection; never reuse a SKU, name or productId-only match.
   const d=detail?.productId===t.productId&&detail?.variantId===t.variantId&&detail?.revision===r.revision?detail:null;
   if(d)row.className='selected';
   for(const v of [t.name,t.productId,t.variantId===null?'Nonvariant':t.variantId,t.active===undefined?'Unknown':t.active?'Active':'Inactive'])text('td',v,row);
   const cell=text('td','',row);const b=text('button',d?'Refresh selection':'Select',cell);b.disabled=!['EXACT_UNIQUE','AMBIGUOUS','CANDIDATES'].includes(r.status);b.onclick=()=>{if(!disposed&&searchId===searchGeneration&&!b.disabled&&result===r)return choose(t);};
   if(workspace){const cb=text('input','',cell);cb.type='checkbox';cb.checked=bulkTargets.has(bulkKey(t));cb.disabled=busy||!!workspace.bulk()||b.disabled;cb.setAttribute?.('aria-label','Include '+t.name+' ('+t.productId+'/'+(t.variantId??'nonvariant')+') in bulk preview');cb.onchange=()=>{if(disposed||busy||workspace.bulk()||rendered!==rowGeneration)return;if(cb.checked&&bulkTargets.size>=20&&!bulkTargets.has(bulkKey(t))){cb.checked=false;extra.alphaBulkStatus.textContent='Maximum 20 checked products.';return;}if(cb.checked)bulkTargets.set(bulkKey(t),{productId:t.productId,variantId:t.variantId});else bulkTargets.delete(bulkKey(t));if(extra.alphaCheckedOnly.checked)renderRows();else renderBulk();};}
   // Withheld != null != known zero. No demo inventory/cost/name fallback and no extra
   // provider reads on sorting/filtering. All rows except the current projection stay unverified.
   for(const v of d?[value(d.sku),money(d.retail),money(d.wholesale),value(d.categoryId),value(d.brandId),d.identifiers===undefined?'Not supplied':d.identifiers.map(c=>`${c.kind}: ${c.value}`).join(' · ')||'None returned',d.complete?'Verified detail':'Incomplete detail']:[...Array(6).fill('Not loaded'),'Select to verify'])text('td',v,row);
   if(extra)for(const v of d?[value(d.description),d.tagIds===undefined?'Not supplied':d.tagIds.join(', ')||'None returned',d.supplierLinks===undefined?'Not supplied':d.supplierLinks.map(x=>`${x.supplierId}: ${value(x.supplierCode)} · ${money(x.cost)}`).join(' | ')||'None returned']:Array(3).fill('Not loaded'))text('td',v,row);
   if(d&&workspace)for(const [index,field] of [[0,'name'],[5,'sku'],[6,'retail'],[7,'wholesale'],[12,'description']])inlineCell(row.children[index],d,field,rendered);
  }
  applyColumns();renderBulk();
 }
 async function search(kind){if(disposed||disconnected)return;const query=nodes.alphaQuery.value,namespace=nodes.alphaNamespace.value;clear();const n=epoch; if(kind==='exact'&&!allowedNamespaces.has(namespace)){status('Choose an identifier type before exact lookup.');return;}status('Searching shared catalog…');try{const r=await consumer.lookup({kind,value:query,...(kind==='exact'?{namespace}:{})});if(disposed||n!==epoch)return;result=r;status(`${r.status} · ${r.candidates.length} candidate(s)${r.complete?'':' · incomplete evidence'}`);renderRows();}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}}

 const bulkKey=t=>JSON.stringify([t.productId,t.variantId]);
 function renderBulk(){
  if(!workspace)return;
  const review=workspace.bulk(),locked=busy||!!review,conflicting=workspace.list().length>0||!!workspace.creation();
  extra.alphaBulkCount.textContent=bulkTargets.size+' checked product(s) — includes hidden rows; maximum 20';
  extra.alphaBulkVisible.disabled=locked||!visibleTargets.length||!['EXACT_UNIQUE','AMBIGUOUS','CANDIDATES'].includes(result?.status);
  extra.alphaBulkClear.disabled=locked||!bulkTargets.size;
  extra.alphaBulkField.disabled=extra.alphaBulkValue.disabled=disconnected||locked;
  extra.alphaBulkPrepare.disabled=locked||conflicting||!bulkTargets.size;
  extra.alphaBulkRecheck.disabled=busy||!review;extra.alphaBulkDiscard.disabled=busy||!review;
  extra.alphaBulkReview.replaceChildren();
  if(conflicting)text('p','Remove individual or creation previews before preparing a separate bulk review.',extra.alphaBulkReview);
  if(review){
   const changed=review.items.filter(p=>p.status==='PREVIEW_ONLY').length;
   text('p',review.items.length+' reviewed products · '+changed+' proposed change(s) · '+(review.items.length-changed)+' unchanged. PREVIEW ONLY — execution disabled.',extra.alphaBulkReview);
   for(const p of review.items){const row=text('div','',extra.alphaBulkReview);row.className='detail-row';text('span',p.name+' · '+p.productId+'/'+(p.variantId??'nonvariant'),row);text('span',formatProposal(p.original)+' → '+formatProposal(p.proposed)+(p.status==='UNCHANGED'?' (unchanged)':' (preview)')+(p.field==='wholesale'?' — supplier binding unverified':''),row);}
  }
 }
 async function prepareBulk(recheck=false){
  if(disposed||busy||!workspace||recheck&&!workspace.bulk()||!recheck&&(workspace.hasProposals()||!bulkTargets.size))return;
  const field=extra.alphaBulkField.value,value=extra.alphaBulkValue.value,previous=workspace.bulk();
  if(!recheck&&(!['retail','wholesale'].includes(field)||!/^\d{1,12}(?:\.\d{1,2})?$/.test(value))){extra.alphaBulkStatus.textContent=error(Error('INVALID_BULK_PREVIEW'));return;}
  const targets=[...bulkTargets.values()],n=++epoch;
  busy=true;clearDetails();renderRows();extra.alphaBulkStatus.textContent='Verifying every checked product through shared reads…';
  try{
   const review=recheck?await consumer.revalidateBulk(previous):await consumer.previewBulk({targets,field,value});
   if(disposed||n!==epoch)return;
   workspace.setBulk(review);busy=false;renderShelf();renderRows();extra.alphaBulkStatus.textContent=recheck?'All reviewed originals revalidated. No execution.':'Bulk review prepared; separate authorization and durable writer unavailable.';
  }catch(e){if(!disposed&&n===epoch){clear();extra.alphaBulkStatus.textContent=error(e);status(error(e));}}
 }
 function stageValue(field,value){
  if(busy||disposed||!editable(detail,field))return false;
  let p;try{
   p=consumer.stage(field,value);
   if(p.productId!==detail.productId||p.variantId!==detail.variantId||p.revision!==detail.revision||p.field!==field)throw Error('TARGET_MISMATCH');
   workspace?.stage(p);renderShelf();
   nodes.alphaReview.textContent=`PREVIEW ONLY — ${p.field}: ${formatProposal(p.original)} → ${formatProposal(p.proposed)}. Product ${p.productId}, variant ${p.variantId??'nonvariant'}, revision ${p.revision}. ${p.capability==='UNSUPPORTED_EFFECT_PREVIEW_ONLY'?'Shared effect not released; preview only.':'Capability and authorization unverified.'} Restore ${p.restoration.amount??p.restoration.value} only with separate approval.`;
   nodes.alphaUndo.disabled=false;if(extra)extra.alphaRevalidate.disabled=false;status('Proposal staged. No change executed.');if(workspace)renderRows();return true;
  }catch(e){
   if(['STALE_REVISION','TARGET_MISMATCH'].includes(e?.message)){clear();}
   else if(p&&workspace){consumer.undo();nodes.alphaReview.textContent='';nodes.alphaUndo.disabled=true;extra.alphaRevalidate.disabled=true;}
   // Validation failures before a new proposal leave the last valid review
   // intact, and the attempted text stays in the editor for correction.
   status(error(e));return false;
  }
 }
 function stage(){const field=nodes.alphaField.value;if(field==='categoryId')return false;return stageValue(field,workspace&&field==='description'?extra.alphaDescription.value:nodes.alphaAmount.value);}
 function undo(){if(disposed||disconnected||busy)return;const p=consumer.review();if(p)workspace?.remove(p);renderShelf();extraEpoch++;if(extra)extra.alphaRevalidate.disabled=true;consumer.undo();nodes.alphaReview.textContent='';nodes.alphaUndo.disabled=true;syncAmount();if(workspace)renderRows();status('Proposal discarded.');}
 nodes.alphaExact.onclick=()=>search('exact');nodes.alphaName.onclick=()=>search('name');nodes.alphaQuery.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();return search('exact');}};nodes.alphaFilter.oninput=renderRows;nodes.alphaSort.onchange=renderRows;nodes.alphaActiveOnly.onchange=renderRows;nodes.alphaField.onchange=syncAmount;nodes.alphaStage.onclick=stage;nodes.alphaUndo.onclick=undo;nodes.alphaClear.onclick=clear;nodes.alphaAmount.onkeydown=e=>{if(e.isComposing)return;if(e.key==='Enter'){e.preventDefault();stage();}if(e.key==='Escape'){e.preventDefault();syncAmount();status('Uncommitted input cancelled.');}};
 if(extra){
  for(const [i,label] of columnLabels.entries()){if(i===0||i===4)continue;const wrapper=text('label','',extra.alphaColumns),cb=text('input','',wrapper);cb.type='checkbox';cb.checked=true;cb.disabled=i===0||i===4;cb.onchange=()=>{if(disposed)return;if(workspace)workspace.visible(i,cb.checked);else cb.checked?hiddenColumns.delete(i):hiddenColumns.add(i);applyColumns();};text('span',label,wrapper);if(workspace){for(const [step,title] of [[-1,'←'],[1,'→']]){const b=text('button',title,wrapper);b.type='button';b.setAttribute?.('aria-label',`Move ${label} ${step<0?'left':'right'}`);b.onclick=()=>{if(!disposed){workspace.move(i,step);applyColumns();}};}const width=text('input','',wrapper);width.type='number';width.min='72';width.max='360';width.placeholder='Width';width.setAttribute?.('aria-label',`${label} width in pixels`);width.onchange=()=>{if(disposed)return;try{workspace.width(i,Number(width.value));applyColumns();extra.alphaLayoutStatus.textContent='Width updated.';}catch(e){extra.alphaLayoutStatus.textContent=e.message;renderLayout();}};layoutControls.push({i,cb,width});}}
  if(workspace){extra.alphaEditPopup.onclick=openEditor;extra.alphaEditDialogClose.onclick=()=>{closeEditor();extra.alphaEditPopup.focus?.();};extra.alphaEditDialog.oncancel=e=>{e.preventDefault();closeEditor();extra.alphaEditPopup.focus?.();};extra.alphaLayout.onchange=()=>{workspace.use(Number(extra.alphaLayout.value));renderLayout();};extra.alphaRenameLayout.onclick=()=>{try{workspace.rename(extra.alphaLayoutName.value);renderLayout();extra.alphaLayoutStatus.textContent='Layout renamed for this session.';}catch(e){extra.alphaLayoutStatus.textContent=e.message;}};extra.alphaResetLayout.onclick=()=>{workspace.reset();renderLayout();extra.alphaLayoutStatus.textContent='Current layout reset.';};renderLayout();extra.alphaCodeStage.onclick=()=>{if(disposed||busy||extra.alphaCodeStage.disabled)return;try{const p=workspace.previewIdentifier(detail,{action:extra.alphaCodeAction.value,kind:extra.alphaCodeKind.value,existing:extra.alphaCodeExisting.value,value:extra.alphaCodeValue.value});renderShelf();renderBulk();extra.alphaCodeExisting.value='';extra.alphaCodeValue.value='';extra.alphaCodeStatus.textContent=p.status==='UNCHANGED'?'Identifier collection returned to the original; preview discarded.':p.operations.length+' identifier change(s) staged — no code changed; global duplicate and writer checks pending.';}catch(e){if(e?.message==='STALE_REVISION'){clear();}extra.alphaCodeStatus.textContent=e.message;}};extra.alphaPrepareLabels.onclick=()=>{if(disposed||busy||extra.alphaPrepareLabels.disabled)return;try{const request=workspace.prepareLabels(detail,{quantity:extra.alphaLabelQty.value,startRow:extra.alphaLabelRow.value,startCol:extra.alphaLabelCol.value});extra.alphaLabelPreview.textContent='PREVIEW ONLY — '+JSON.stringify(request);}catch(e){extra.alphaLabelPreview.textContent=e.message;}};extra.alphaQueueLabel.onclick=()=>{if(disposed||busy||extra.alphaQueueLabel.disabled)return;try{workspace.queueLabel(detail,extra.alphaLabelQty.value);renderShelf();extra.alphaLabelPreview.textContent='Selected label list updated; prices must be rechecked.';}catch(e){extra.alphaLabelPreview.textContent=e.message;}};extra.alphaPrepareLabelBatch.onclick=async()=>{if(disposed||busy||extra.alphaPrepareLabelBatch.disabled)return;const entries=workspace.labelList(),position={startRow:extra.alphaLabelRow.value,startCol:extra.alphaLabelCol.value},n=++epoch;busy=true;clearDetails();renderRows();extra.alphaLabelPreview.textContent='Rechecking selected label products…';try{const checked=await consumer.revalidateLabelTargets(entries);if(disposed||n!==epoch)return;if(position.startRow!==extra.alphaLabelRow.value||position.startCol!==extra.alphaLabelCol.value){busy=false;renderShelf();extra.alphaLabelPreview.textContent='Sheet position changed; prepare again.';return;}const request=workspace.prepareLabelBatch(checked,position);busy=false;renderShelf();extra.alphaLabelPreview.textContent='PREVIEW ONLY — '+JSON.stringify(request);}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}};for(const n of [extra.alphaLabelQty,extra.alphaLabelRow,extra.alphaLabelCol])n.oninput=()=>{clearPdf();extra.alphaLabelPreview.textContent='Prepare updated preview.';};
  // Explicit render action, not a mutation or automatic print. The approved host
  // must independently verify current canonical targets and use the existing
  // Avery renderer; never trust this browser preview as server evidence.
  extra.alphaRenderLabelBatch.onclick=async()=>{
   if(disposed||busy||extra.alphaRenderLabelBatch.disabled||!rendererAvailable)return;
   const entries=workspace.labelList(),position={startRow:extra.alphaLabelRow.value,startCol:extra.alphaLabelCol.value},n=++epoch;
   busy=true;clearDetails();renderRows();extra.alphaLabelPreview.textContent='Rechecking selected label products…';
   const generation=pdfEpoch;
   const unchanged=()=>!disposed&&n===epoch&&generation===pdfEpoch&&position.startRow===extra.alphaLabelRow.value&&position.startCol===extra.alphaLabelCol.value;
   try{
    const checked=await consumer.revalidateLabelTargets(entries);
    if(!unchanged()){if(!disposed&&n===epoch){busy=false;renderShelf();}return;}
    const request=workspace.prepareLabelBatch(checked,position);
    const selections=checked.map(d=>({productId:d.productId,variantId:d.variantId,revision:d.revision,qty:Number(d.quantity)}));
    const pdf=await renderLabelPdf({request,selections});
    if(!unchanged()){if(!disposed&&n===epoch){busy=false;renderShelf();}return;}
    if(!(pdf instanceof Blob)||!/^application\/pdf$/i.test(pdf.type)||pdf.size<5||pdf.size>32*1024*1024||new TextDecoder().decode(await pdf.slice(0,5).arrayBuffer())!=='%PDF-')throw Error('PDF_INVALID');
    if(!unchanged()){if(!disposed&&n===epoch){busy=false;renderShelf();}return;}
    busy=false;renderShelf();pdfUrl=urls.createObjectURL(pdf);const link=text('a','Open PDF preview / print',extra.alphaPdfLink);link.href=pdfUrl;link.target='_blank';link.rel='noopener noreferrer';
    extra.alphaLabelPreview.textContent='PDF ready. Review before printing.';
   }catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}
  };}
  if(workspace)extra.alphaRevalidateShelf.onclick=async()=>{if(disposed||busy||extra.alphaRevalidateShelf.disabled)return;const entries=workspace.list(),n=++epoch;busy=true;clearDetails();renderRows();extra.alphaShelfStatus.textContent='Rechecking all staged originals…';try{const checked=await consumer.revalidateShelf(entries);if(disposed||n!==epoch)return;busy=false;renderShelf();extra.alphaShelfStatus.textContent=`${checked.length} staged original(s) revalidated — read-only, execution remains disabled.`;status('All staged originals rechecked. Select a product to load details.');}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}};
  if(workspace){
   extra.alphaDescription.onkeydown=e=>{if(disposed||e.isComposing||nodes.alphaField.value!=='description')return;if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();stage();}else if(e.key==='Escape'){e.preventDefault();syncAmount();status('Uncommitted input cancelled.');}};
   for(const id of ['alphaFilterField1','alphaFilterOp1','alphaFilterField2','alphaFilterOp2','alphaFilterCombine','alphaCheckedOnly'])extra[id].onchange=renderRows;
   for(const id of ['alphaFilterValue1','alphaFilterValue2'])extra[id].oninput=renderRows;
   extra.alphaFilterReset.onclick=()=>{if(disposed)return;nodes.alphaFilter.value='';nodes.alphaActiveOnly.checked=false;extra.alphaCheckedOnly.checked=false;extra.alphaFilterCombine.value='and';for(const i of [1,2]){extra['alphaFilterField'+i].value='';extra['alphaFilterOp'+i].value='contains';extra['alphaFilterValue'+i].value='';}renderRows();};
   extra.alphaBulkVisible.onclick=()=>{if(disposed||busy||workspace.bulk()||extra.alphaBulkVisible.disabled)return;const next=new Map(bulkTargets);for(const t of visibleTargets)next.set(bulkKey(t),{productId:t.productId,variantId:t.variantId});if(next.size>20){extra.alphaBulkStatus.textContent='Maximum 20 checked products; narrow the filter.';return;}bulkTargets.clear();for(const [k,t] of next)bulkTargets.set(k,t);renderRows();};
   extra.alphaBulkClear.onclick=()=>{if(disposed||busy||workspace.bulk())return;bulkTargets.clear();renderRows();};
   extra.alphaBulkPrepare.onclick=()=>prepareBulk();extra.alphaBulkRecheck.onclick=()=>prepareBulk(true);
   extra.alphaBulkDiscard.onclick=()=>{if(disposed||busy)return;workspace.discardBulk();syncAmount();renderShelf();renderRows();extra.alphaBulkStatus.textContent='Bulk preview discarded. No change executed.';};
   extra.alphaCreatePreview.onclick=()=>{if(disposed||disconnected||busy)return;try{const p=workspace.previewCreation({name:extra.alphaCreateName.value,sku:extra.alphaCreateSku.value,retail:extra.alphaCreateRetail.value});renderShelf();renderBulk();extra.alphaCreateStatus.textContent='PREVIEW ONLY — '+JSON.stringify(p.desired)+'. Shared canonical allocation, duplicate check, tax basis and durable approval required.';}catch(e){workspace.discardCreation();renderShelf();extra.alphaCreateStatus.textContent=e.message;}};extra.alphaCreateDiscard.onclick=()=>{if(disposed||disconnected||busy)return;workspace.discardCreation();for(const k of ['alphaCreateName','alphaCreateSku','alphaCreateRetail'])extra[k].value='';renderShelf();renderBulk();extra.alphaCreateStatus.textContent='Creation candidate discarded.';};for(const k of ['alphaCreateName','alphaCreateSku','alphaCreateRetail'])extra[k].oninput=()=>{if(disposed)return;workspace.discardCreation();renderShelf();renderBulk();extra.alphaCreateStatus.textContent='Review updated candidate.';};}
  extra.alphaWriteStatus.textContent='Core R3 released for integration: standalone create/name/SKU/retail. Execution unavailable until shared stage, approvals and actual runtime are commissioned; wholesale, variants and identifier effects remain unsupported.';
  extra.alphaLoadReference.onclick=async()=>{if(disposed||!detail)return;const n=epoch,x=++extraEpoch,t=detail,kind=extra.alphaReferenceKind.value;extra.alphaReferenceResult.textContent='Loading verified reference data…';try{const r=kind==='definitions'||kind==='values'?await consumer.customFields(kind):await consumer.references(kind);if(disposed||n!==epoch||x!==extraEpoch)return;if(r.revision!==t.revision||kind==='values'&&(r.productId!==t.productId||r.variantId!==t.variantId))throw Error('STALE_REVISION');extra.alphaReferenceResult.replaceChildren();text('p',r.complete?'Complete returned coverage':'Incomplete returned coverage',extra.alphaReferenceResult);for(const item of r.items){const key=item.id??item.definitionId;const label=kind==='values'?value(item.value):value(item.title??item.name);const line=text('p',`${key}: ${label}`,extra.alphaReferenceResult);if(workspace&&kind==='categories'&&r.complete&&editable(t,'categoryId')){const chooseCategory=text('button','Stage category preview',line);chooseCategory.type='button';chooseCategory.onclick=()=>{if(disposed||busy||n!==epoch||x!==extraEpoch||detail!==t||!Array.from(extra.alphaReferenceResult.children).includes(line))return;nodes.alphaField.value='categoryId';syncAmount();if(stageValue('categoryId',item.id))syncAmount();};}}if(!r.items.length)text('p','No entries returned.',extra.alphaReferenceResult);}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}};
  extra.alphaRevalidate.onclick=async()=>{if(disposed||!detail||extra.alphaRevalidate.disabled)return;const n=++epoch,t=detail;busy=true;renderShelf();clearDetails();renderRows();const currentExtra=extraEpoch;nodes.alphaReview.textContent='Rechecking original observation…';try{const p=await consumer.revalidate();if(disposed||n!==epoch||currentExtra!==extraEpoch)return;if(p.productId!==t.productId||p.variantId!==t.variantId||p.revision!==t.revision)throw Error('TARGET_MISMATCH');const refreshed=consumer.currentDetail();if(!refreshed||refreshed.productId!==t.productId||refreshed.variantId!==t.variantId||refreshed.revision!==t.revision)throw Error('TARGET_MISMATCH');busy=false;renderShelf();show(refreshed);renderRows();nodes.alphaReview.textContent=`REVALIDATED PREVIEW — ${p.field}: ${formatProposal(p.original)} → ${formatProposal(p.proposed)}. Checked ${p.revalidatedAt}. Execution remains disabled.`;nodes.alphaUndo.disabled=false;extra.alphaRevalidate.disabled=false;status('Original value revalidated. No change executed.');}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}};
 }
 clear();
 if(disconnected){
  // Explicit presentation mode, never selected by an API failure. No session,
  // read consumer, network callback, label adapter or writer exists in this mode.
  for(const n of [nodes.alphaQuery,nodes.alphaNamespace,nodes.alphaExact,nodes.alphaName,nodes.alphaField,nodes.alphaAmount,nodes.alphaStage,nodes.alphaUndo,extra.alphaDescription,extra.alphaEditPopup,extra.alphaReferenceKind,extra.alphaLoadReference,extra.alphaCodeAction,extra.alphaCodeKind,extra.alphaCodeExisting,extra.alphaCodeValue,extra.alphaCodeStage,extra.alphaCreateName,extra.alphaCreateSku,extra.alphaCreateRetail,extra.alphaCreatePreview,extra.alphaCreateDiscard,extra.alphaLabelQty,extra.alphaLabelRow,extra.alphaLabelCol])n.disabled=true;
  nodes.alphaExact.onclick=nodes.alphaName.onclick=nodes.alphaQuery.onkeydown=null;
  extra.alphaCreateStatus.textContent='Creation requires current employee authorization and the shared writer.';
 }
 return Object.freeze({clear,dispose(){disposed=true;detachColumnDrag();clear();if(workspace)extra.alphaEditDialog.oncancel=null;for(const n of [...Object.values(nodes),...Object.values(extra??{})]){n.onclick=n.onkeydown=n.onchange=n.oninput=null;}}});
}
