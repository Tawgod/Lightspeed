// Native Product Manager host adapter. Core remains the only writer, and
// security remains the only authorization authority. Partial catalog coverage
// never implies absence, but a returned exact original can be edited.
export function pmMutationIntent(d,field,value,supplierId){
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const text=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
 const money=x=>typeof x==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(x);
 const canon=x=>x.includes('.')?x.replace(/0+$/,'').replace(/\.$/,''):x;
 const description=x=>x===null||typeof x==='string'&&x.length>0&&x.length<=2000&&x.trim()===x&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x);
 const validCodes=x=>Array.isArray(x)&&x.length>0&&x.length<=16&&x.every(c=>c&&['CUSTOM','UPC','EAN','ISBN','ITF','JAN'].includes(c.kind)&&text(c.value)&&Object.keys(c).length===2)&&new Set(x.map(c=>JSON.stringify([c.kind,c.value]))).size===x.length;
 if(!d||!uuid(d.productId)||!(d.variantId===null||d.variantId===d.productId))throw Error('Select an exact current product.');
 let before,operation;
 switch(field){
 case 'retail':
  if(d.retail?.currency!=='USD'||d.retail?.basis!=='price_excluding_tax'||!money(d.retail.amount)||!money(value))throw Error('An observed USD ex-tax retail amount is required.');
  before=d.retail.amount;if(canon(before)===canon(value))throw Error('Value unchanged.');operation='product.retail';break;
 case 'name':case 'sku':
  if(!text(d[field])||!text(value)||field==='name'&&d.variantId!==null||field==='sku'&&(!validCodes(d.identifiers)||d.identifiers.filter(c=>c.kind==='CUSTOM'&&c.value===d.sku).length!==1))throw Error('The exact original or required identifier evidence is unavailable.');
  before=d[field];operation='product.'+field;break;
 case 'description':
  if(d.variantId!==null||!Object.hasOwn(d,field)||!description(d[field])||!description(value))throw Error('The exact standalone description is unavailable or exceeds the supported limit.');
  before=d[field];operation='product.description';break;
 case 'brandId':case 'categoryId':
  if(d.variantId!==null||!Object.hasOwn(d,field)||!(d[field]===null||uuid(d[field]))||!(value===null||uuid(value)))throw Error('An observed exact standalone reference is required.');
  before=d[field];operation=field==='brandId'?'product.brand':'product.category';break;
 case 'identifiers':
  if(!validCodes(d.identifiers)||!validCodes(value))throw Error('A complete, supported identifier collection (1–16) is required.');
  before=d.identifiers;operation='product.codes';break;
 case 'supplier':
  if(!uuid(supplierId)||!Array.isArray(d.supplierLinks)||d.supplierLinks.length>8)throw Error('Exact observed supplier associations are required.');
  {const links=d.supplierLinks.filter(s=>s.supplierId===supplierId);
   if(links.length!==1)throw Error('Select an existing verified supplier association.');
   const s=links[0];
   if(!Object.hasOwn(s,'cost')||!(s.cost===null||s.cost.currency==='USD'&&s.cost.basis==='supplier_price'&&money(s.cost.amount))||!(s.supplierCode===undefined||text(s.supplierCode)))throw Error('Supplier cost or code evidence is incomplete.');
   before={code:s.supplierCode??null,price:s.cost===null?null:s.cost.amount};
   if(!value||!(value.code===null||text(value.code))||!(value.price===null||money(value.price)))throw Error('Enter a valid supplier code and nonnegative cost.');
  }operation='product.supplier';break;
 default:throw Error('This field is not supported by the live Writer.');
 }
 if(JSON.stringify(before)===JSON.stringify(value))throw Error('Value unchanged.');
 const input={productId:d.productId,variantId:d.variantId,...(field==='supplier'?{supplierId}:{}),before,value};
 if(JSON.stringify({operation,requestId:'00000000-0000-4000-8000-000000000000',input}).length>4096)throw Error('Request exceeds the Writer limit.');
 return {operation,input};
}
function createPmLiveWriter({root,get,mutate,mutationStatus}){
 const doc=root.ownerDocument,win=doc.defaultView??window,el=id=>root.querySelector('#'+id),status=el('alphaWriteStatus'),key='hc.pm.write.pending.v1';
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 let closed=false,busy=false,pending=null,storageOk=true,receiptButton=null;
 try{pending=win.sessionStorage.getItem(key);if(pending!==null&&!uuid(pending))storageOk=false}catch{storageOk=false}
 const say=x=>{if(!closed&&status)status.textContent=x};
 const available=()=>!closed&&!busy&&!pending&&storageOk;
 const sync=()=>{if(receiptButton)receiptButton.disabled=closed||busy||!uuid(pending)||!storageOk};
 function persist(v){try{if(v===null)win.sessionStorage.removeItem(key);else win.sessionStorage.setItem(key,v);pending=v;return true}catch{storageOk=false;say('Receipt storage unavailable. Do not resubmit. Retain request ID '+(pending??v??''));return false}}
 function result(r,id){const b=r.body;
  if(r.status===200&&b?.retryAllowed===false&&b.state==='verified'&&b.result?.requestId===id&&uuid(b.result.providerId)&&/^alpha2-[a-f0-9]{64}$/.test(b.result.revision??'')){
   say('Saved and independently verified. Product ID: '+b.result.providerId+' · Request ID: '+id);persist(null);return true;
  }
  if(r.status===200&&b?.retryAllowed===false&&['conflict','revision_conflict'].includes(b.state)){
   say('Not applied. Refresh and review the exact original before another attempt. Request ID: '+id);persist(null);return false;
  }
  say('Outcome unconfirmed. Check the original receipt; do not resubmit. Request ID: '+id);return false;
 }
 async function submit(q,current,refresh){
  if(!available()||!current())return;
  if(!win.confirm('Apply this real Lightspeed change?\n\n'+JSON.stringify(q,null,2))||!current())return;
  const id=win.crypto.randomUUID();
  if(!persist(id)){sync();return}
  busy=true;sync();say('Saving and verifying provider readback… Request ID: '+id);
  try{const r=await mutate({...q,requestId:id});if(!closed){const ok=result(r,id);if(ok&&current())try{await refresh?.()}catch{}}}
  catch{say('Outcome unconfirmed. Check original receipt: '+id)}
  finally{busy=false;sync()}
 }
 function button(parent,label){const b=doc.createElement('button');b.type='button';b.textContent=label;parent.append(b);return b}
 function addEditor(cell,d,field,current,refresh){
  let sample,original;
  if(field==='retail')original=d.retail?.amount;
  else if(field==='description')original=d.description;
  else original=d[field];
  // Eligibility is independent of global completeness. No missing-original
  // edits. Exact server validation still checks family/field/source and rights.
  try{const alternative=field==='retail'?(Number(original)===0?'1':'0'):field==='description'?(original==='test'?'other':'test'):(original==='test'?'other':'test');sample=pmMutationIntent(d,field,alternative)}catch{return}
  if(!sample)return;
  const edit=button(cell,'Edit');
  edit.onclick=()=>{if(!available()||!current())return;
   const dialog=el('alphaEditDialog'),host=el('alphaEditDialogFields'),title=el('alphaEditDialogTitle');
   if(!dialog||!host||!title||dialog.open||typeof dialog.showModal!=='function')return;
   title.textContent='Edit '+d.name+' · '+field;host.replaceChildren();const row=doc.createElement('div');row.className='pm-dialog-field';host.append(row);
   const saved=doc.createElement('p');saved.textContent='Observed original: '+(original??'(empty)');row.append(saved);
   const input=doc.createElement(field==='description'?'textarea':'input');input.value=original??'';input.setAttribute('aria-label','New '+field);if(field==='retail')input.inputMode='decimal';row.append(input);
   const message=doc.createElement('p');message.setAttribute('role','status');row.append(message);
   const save=button(row,'Review & save'),cancel=button(row,'Cancel');cancel.onclick=()=>dialog.close();
   save.onclick=async()=>{if(!dialog.open||!current()||!available())return;try{const q=pmMutationIntent(d,field,field==='description'&&!input.value.trim()?null:input.value.trim());save.disabled=true;await submit(q,current,refresh);if(dialog.open)dialog.close()}catch(e){message.textContent=e.message;save.disabled=false}};
   dialog.showModal();input.focus();
  };
 }
 function addReference(cell,d,field,current,refresh){
  if(d.variantId!==null||!Object.hasOwn(d,field)||!(d[field]===null||uuid(d[field])))return;
  const b=button(cell,'Choose '+(field==='brandId'?'brand':'category'));
  b.onclick=async()=>{if(!available()||!current())return;b.disabled=true;
   try{const r=await get('/api/hc/v1/'+(field==='brandId'?'brands':'categories'));if(!available()||!current())return;
    const data=r.body?.data;
    if(r.status!==200||r.body?.version!=='hc.alpha.read/1'||r.body?.readOnly!==true||!Array.isArray(data)||data.some(x=>!uuid(x?.id)||typeof x.name!=='string')||new Set(data.map(x=>x.id)).size!==data.length)throw Error();
    const s=doc.createElement('select');s.setAttribute('aria-label','Choose exact reference');s.append(new win.Option('Choose reference',''),new win.Option('Remove association','none'),...data.map(x=>new win.Option(x.name+' · '+x.id,x.id)));cell.append(s);const save=button(cell,'Review & save');
    save.onclick=async()=>{if(!available()||!current()||!s.value)return;try{const v=s.value==='none'?null:s.value;if(v!==null&&!data.some(x=>x.id===v))throw Error('Choose a returned reference.');await submit(pmMutationIntent(d,field,v),current,refresh)}catch(e){say(e.message)}};
   }catch{say('Reference data unavailable. No change submitted.');if(current())b.disabled=false}
  };
 }
 function addSupplier(cell,d,s,current,refresh){
  if(!Array.isArray(d.supplierLinks)||d.supplierLinks.length>8||!uuid(s.supplierId))return;
  try{pmMutationIntent(d,'supplier',{code:s.supplierCode==='test'?'other':'test',price:s.cost?.amount??null},s.supplierId)}catch{return}
  const b=button(cell,'Edit supplier code / cost');b.onclick=()=>{if(!available()||!current())return;b.disabled=true;const code=doc.createElement('input'),price=doc.createElement('input');code.setAttribute('aria-label','Supplier item code');price.setAttribute('aria-label','Supplier cost USD ex-tax');price.inputMode='decimal';code.value=s.supplierCode??'';price.value=s.cost?.amount??'';cell.append(code,price);const save=button(cell,'Review & save'),cancel=button(cell,'Cancel');cancel.onclick=()=>{code.remove();price.remove();save.remove();cancel.remove();b.disabled=false};
   save.onclick=async()=>{if(!available()||!current())return;try{await submit(pmMutationIntent(d,'supplier',{code:code.value.trim()||null,price:price.value.trim()||null},s.supplierId),current,refresh)}catch(e){say(e.message)}};
  };
 }
 function addCodes(cell,d,current,refresh){
  if(!Array.isArray(d.identifiers)||d.identifiers.length>16||!d.identifiers.length)return;
  try{pmMutationIntent(d,'identifiers',[...d.identifiers].reverse().concat([{kind:'CUSTOM',value:'test-new-code'}]).slice(0,16))}catch{return}
  const b=button(cell,'Edit identifier collection');b.onclick=()=>{if(!available()||!current())return;b.disabled=true;const entries=d.identifiers.map(x=>({...x})),box=doc.createElement('div');cell.append(box);
   function render(){box.replaceChildren();entries.forEach((entry,i)=>{const line=doc.createElement('div'),kind=doc.createElement('select'),value=doc.createElement('input');kind.append(...['CUSTOM','UPC','EAN','ISBN','ITF','JAN'].map(x=>new win.Option(x,x)));kind.value=entry.kind;value.value=entry.value;value.setAttribute('aria-label','Identifier '+(i+1));line.append(kind,value);box.append(line);kind.onchange=()=>entry.kind=kind.value;value.oninput=()=>entry.value=value.value;button(line,'Remove').onclick=()=>{entries.splice(i,1);render()};return line});
    const add=button(box,'Add identifier');add.disabled=entries.length>=16;add.onclick=()=>{entries.push({kind:'UPC',value:''});render()};button(box,'Cancel').onclick=()=>{box.remove();b.disabled=false};button(box,'Review & save').onclick=async()=>{if(!available()||!current())return;try{await submit(pmMutationIntent(d,'identifiers',entries.map(x=>({kind:x.kind,value:x.value.trim()}))),current,refresh)}catch(e){say(e.message)}};
   }render();
  };
 }
 function mountCreate(){const review=el('alphaCreatePreview'),name=el('alphaCreateName'),sku=el('alphaCreateSku'),retail=el('alphaCreateRetail'),creation=el('alphaCreateStatus');
  if(!review||!name||!sku||!retail||!status)return;
  review.textContent='Review & create in Lightspeed';
  review.onclick=async()=>{if(!available())return;try{const input=scannerProductIntent({name:name.value.trim(),sku:sku.value.trim(),retail:retail.value.trim()});await submit({operation:'product.create',input},()=>!closed,()=>{name.value=sku.value=retail.value='';if(creation)creation.textContent='Product created and independently verified.'})}catch(e){if(creation)creation.textContent=e.message}};
  receiptButton=button(status.parentElement,'Check original receipt');receiptButton.onclick=async()=>{if(closed||busy||!uuid(pending)||!storageOk)return;const id=pending;busy=true;sync();try{result(await mutationStatus(id),id)}catch{say('Receipt unavailable; do not submit again. Request ID: '+id)}finally{busy=false;sync()}};
  say(!storageOk?'Receipt storage unavailable; writes disabled.':pending?'Check original receipt before another write: '+pending:'Live individual product changes and creation use the shared Writer. Bulk and restoration remain unavailable.');sync();
 }
 return {addEditor,addReference,addSupplier,addCodes,mountCreate,close(){closed=true;sync()}};
}
export function patchProductManagerWrites(html,createIntent){
 const replace=(from,to)=>{if(html.split(from).length!==2)throw Error('PM_NATIVE_WRITER_SEAM_CHANGED '+from.slice(0,80));html=html.replace(from,to)};
 replace("(()=>{\nconst reader=(()=>{","(()=>{\n"+pmMutationIntent.toString()+"\n"+createIntent.toString()+"\n"+createPmLiveWriter.toString()+"\nconst reader=(()=>{");
 replace("function bindCoreAlphaView(root,consumer,{extended=false,workspace=null,renderLabelPdf,disconnected=false}={})","function bindCoreAlphaView(root,consumer,{extended=false,workspace=null,renderLabelPdf,disconnected=false,liveWrites}={})");
 replace("function inlineCell(cell,d,field,generation){\n  if(!workspace||!editable(d,field))return;","function inlineCell(cell,d,field,generation){\n  if(liveWrites){const current=()=>!disposed&&!busy&&generation===rowGeneration&&detail===d&&!cell.hidden;liveWrites.addEditor(cell,d,field,current,()=>choose(d));return;}\n  if(!workspace||!editable(d,field))return;");
 replace("text('label',k,row);text('span',v,row);}\n text('h3','Product identifiers (read only)'","text('label',k,row);text('span',v,row);if(liveWrites&&['Brand ID','Category ID'].includes(k))liveWrites.addReference(row,d,k==='Brand ID'?'brandId':'categoryId',()=>!disposed&&detail===d,()=>choose(d));}\n text('h3','Product identifiers'");
 replace("text('h3','Supplier links',nodes.alphaDetails);","if(liveWrites)liveWrites.addCodes(nodes.alphaDetails,d,()=>!disposed&&detail===d,()=>choose(d));\n text('h3','Supplier links',nodes.alphaDetails);");
 replace("else for(const s of d.supplierLinks)text('p',\x60\${s.supplierId} · \${value(s.supplierCode)} · \${money(s.cost)}\x60,nodes.alphaDetails);".replace(/\\\$/g,'$'),"else for(const s of d.supplierLinks){const line=text('div',s.supplierId+' · '+value(s.supplierCode)+' · '+money(s.cost),nodes.alphaDetails);if(liveWrites)liveWrites.addSupplier(line,d,s,()=>!disposed&&detail===d,()=>choose(d));}");
 replace("function mountProductManager({root,get,onSessionInvalidated,buildLabelPrintRequest,renderLabelPdf,reviewedReadTarget}={})","function mountProductManager({root,get,onSessionInvalidated,buildLabelPrintRequest,renderLabelPdf,reviewedReadTarget,mutate,mutationStatus}={})");
 replace("let view,unsubscribe,closed=false;","let view,unsubscribe,closed=false,liveWrites;");
 replace("try{view?.dispose();}finally{mountedRoots.delete(root);root.replaceChildren();if(typeof unsubscribe==='function')unsubscribe();}","try{liveWrites?.close();view?.dispose();}finally{mountedRoots.delete(root);root.replaceChildren();if(typeof unsubscribe==='function')unsubscribe();}");
 replace("root.innerHTML=pageBody;\n   view=bindCoreAlphaView","root.innerHTML=pageBody;\n   if(typeof mutate==='function'&&typeof mutationStatus==='function')liveWrites=createPmLiveWriter({root,get:protectedGet,mutate,mutationStatus});\n   view=bindCoreAlphaView");
 replace("{extended:true,workspace:createWorkspace({buildLabelPrintRequest}),renderLabelPdf:","{extended:true,liveWrites,workspace:createWorkspace({buildLabelPrintRequest}),renderLabelPdf:");
 replace("  unsubscribe=onSessionInvalidated(close);","  liveWrites?.mountCreate();\n  unsubscribe=onSessionInvalidated(close);");
 return html;
}
