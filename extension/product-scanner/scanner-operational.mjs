// Operational Scanner owner mount for the shared protected host.
// No standalone server, credentials, vendor transport, storage, fixture, or write path.
import {mountScannerLookup} from './scanner-lookup-ui.mjs';
import {parseDelimited,classifyDocument,suggestColumnMapping,validateIntakeTemplate,previewDocumentRows,DOCUMENT_FIELDS,DOCUMENT_INTAKE_VERSION} from './document-intake.mjs';
export const scannerRoute=Object.freeze({id:'scanner',path:'/tools/product-scanner/',owner:'Product Scanner'});
const required=['catalog.lookup','catalog.selection','product.read'];
const allowed=new Set([...required,'catalog.name']);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN'];
const types=['PRODUCT_LIST','INVOICE','ORDER_CONFIRMATION','SHIPPING_NOTICE'];
const exact=(q,keys)=>q&&Object.getPrototypeOf(q)===Object.prototype&&Object.keys(q).every(k=>keys.includes(k));
const query=(path,q)=>'/api/hc/v1/'+path+'?'+new URLSearchParams(q);
export function createScannerReadPort({get,releaseOperations}={}){
 if(typeof get!=='function'||!Array.isArray(releaseOperations)||releaseOperations.some(op=>!allowed.has(op))||new Set(releaseOperations).size!==releaseOperations.length)throw Error('REVIEWED_RELEASE_REQUIRED');
 const ops=new Set(releaseOperations);
 async function request(op,q){
  if(!ops.has(op))throw Error('DENIED');
  let path;
  if(op==='catalog.lookup'&&exact(q,['value','kind','supplierId','manufacturerId'])&&typeof q.value==='string')path=query('catalog/lookup',q);
  else if(op==='catalog.name'&&exact(q,['q','limit','matchFields'])&&typeof q.q==='string')path=query('catalog/search',q);
  else if((op==='catalog.selection'||op==='product.read')&&exact(q,['productId','variantId'])&&id(q.productId)&&Object.hasOwn(q,'variantId')&&(q.variantId===''||id(q.variantId)))path=query(op==='catalog.selection'?'catalog/selection':'products/'+q.productId,op==='catalog.selection'?q:{variantId:q.variantId});
  else throw Error('INVALID_SHARED_QUERY');
  const r=await get(path);
  if(r?.status!==200)throw Error(r?.status===401||r?.status===403?'DENIED':'UNAVAILABLE');
  return r.body;
 }
 return Object.freeze({lookup:required.every(op=>ops.has(op)),name:ops.has('catalog.name'),request});
}
const mounted=new WeakSet();
const make=(doc,parent,tag,text='')=>{const e=doc.createElement(tag);e.textContent=text;parent.append(e);return e;};
function option(doc,select,value,label=value){const e=make(doc,select,'option',label);e.value=value;return e;}
function label(doc,parent,text,tag,id){const l=make(doc,parent,'label',text),e=make(doc,l,tag);e.id=id;return e;}
function button(doc,parent,text,id){const e=make(doc,parent,'button',text);e.type='button';e.id=id;return e;}
function status(doc,parent,id,text){const e=make(doc,parent,'p',text);e.id=id;e.setAttribute('role','status');return e;}
function mountLookup(root,port){
 const doc=root.ownerDocument;
 make(doc,root,'h2','Product lookup');
 if(!port.lookup){make(doc,root,'p','Barcode and product lookup unavailable — shared catalog search, selection and product read are not released together.');return ()=>{};}
 const mode=status(doc,root,'lookup-mode','');
 const form=make(doc,root,'form');form.id='identifier-lookup';
 const search=label(doc,form,'Search mode','select','scan-search-mode');option(doc,search,'identifier','Barcode / identifier');if(port.name){option(doc,search,'name','Product name');option(doc,search,'ranked','Ranked search');}search.value='identifier';
 const kind=label(doc,form,'Identifier type','select','scan-kind');option(doc,kind,'','All identifier types');for(const k of kinds)option(doc,kind,k);kind.value='';
 const input=label(doc,form,'Scan or enter identifier','input','scan-identifier');input.type='text';input.maxLength=256;input.autocomplete='off';input.spellcheck=false;input.disabled=true;
 button(doc,form,'Find product','scan-find').disabled=true;
 status(doc,root,'lookup-status','');make(doc,root,'div').id='lookup-results';
 const dispose=mountScannerLookup(root,{request:port.request});
 if(typeof dispose!=='function')throw Error('SCANNER_MOUNT_FAILED');return ()=>{try{dispose();}finally{input.value='';root.replaceChildren();}};
}
// Actual local supplier text review: browser memory only. No upload, PO/product
// write, central template store, formula execution, OCR, or fictional data.
function mountLocalReview(root){
 const doc=root.ownerDocument;let closed=false,epoch=0,previewEpoch=0,rows=[],mapping=[],sourceType='TSV';
 make(doc,root,'h2','Supplier document review');
 make(doc,root,'p','Open a local CSV/TSV file or paste spreadsheet cells. Files stay in this browser session; review only, no saved records or automatic reconciliation.');
 const file=label(doc,root,'Local document','input','scanner-document-file');file.type='file';file.accept='.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain';
 const input=label(doc,root,'Paste supplier rows','textarea','scanner-document-text');input.rows=6;input.spellcheck=false;
 const sep=label(doc,root,'Separator','select','scanner-document-separator');for(const [v,t] of [['tab','Tab'],['comma','Comma'],['semicolon','Semicolon']])option(doc,sep,v,t);sep.value='tab';
 const type=label(doc,root,'Confirm document type','select','scanner-document-type');option(doc,type,'UNKNOWN','Choose type');for(const t of types)option(doc,type,t,t.replaceAll('_',' '));type.value='UNKNOWN';
 const inspect=button(doc,root,'Inspect document','scanner-document-inspect'),preview=button(doc,root,'Review mapped rows','scanner-document-preview');preview.disabled=true;
 const message=status(doc,root,'scanner-document-status','No document loaded.'),map=make(doc,root,'div'),out=make(doc,root,'div');map.id='scanner-document-map';out.id='scanner-document-results';out.className='scanner-review-results';
 const listeners=[],mapListeners=[];
 const on=(e,k,fn,group=listeners)=>{const guard=event=>{if(!closed)return fn(event);};e.addEventListener(k,guard);group.push(()=>e.removeEventListener(k,guard));};
 const clearOutput=()=>{previewEpoch++;out.replaceChildren();};
 const reset=()=>{epoch++;for(const remove of mapListeners.splice(0))remove();rows=[];mapping=[];map.replaceChildren();clearOutput();preview.disabled=true;type.value='UNKNOWN';};
 const mappingChanged=()=>{epoch++;clearOutput();};
 function inspectText(){
  reset();try{
   const delimiter={tab:'\t',comma:',',semicolon:';'}[sep.value];rows=parseDelimited(input.value,{delimiter});if(!rows.length)throw Error('EMPTY_DOCUMENT');
   sourceType=delimiter==='\t'?'TSV':'CSV';const guess=classifyDocument({headers:rows[0],text:input.value});const suggestions=suggestColumnMapping(rows[0]);
   for(const f of DOCUMENT_FIELDS){const s=label(doc,map,f,'select','scanner-map-'+f);option(doc,s,'','Not mapped');rows[0].forEach((h,i)=>option(doc,s,String(i),(i+1)+': '+h));s.value=Object.hasOwn(suggestions.suggestions,f)?String(suggestions.suggestions[f]):'';on(s,'change',mappingChanged,mapListeners);mapping.push([f,s]);}
   preview.disabled=false;message.textContent=(rows.length-1)+' source rows. Suggested type: '+guess.suggestedType+'. Confirm the type and mappings; '+suggestions.ambiguous.length+' ambiguous mapping(s).';
  }catch(e){reset();message.textContent='Cannot inspect: '+e.message;}
 }
 on(input,'input',()=>{reset();message.textContent='Inspect changed document.';});on(sep,'change',()=>{reset();message.textContent='Inspect with changed separator.';});on(type,'change',mappingChanged);on(inspect,'click',inspectText);
 on(file,'change',async()=>{reset();input.value='';const g=epoch,f=file.files?.[0];if(!f)return;if(f.size>2000000||!/\.(csv|tsv|txt)$/i.test(f.name)){message.textContent='Choose a CSV, TSV or text file under 2 MB.';return;}try{const v=await f.text();if(closed||g!==epoch)return;input.value=v;if(/\.csv$/i.test(f.name))sep.value='comma';if(/\.tsv$/i.test(f.name))sep.value='tab';inspectText();}catch{if(!closed&&g===epoch)message.textContent='File could not be read.';}});
 on(preview,'click',()=>{
  clearOutput();try{
   const t=validateIntakeTemplate({version:DOCUMENT_INTAKE_VERSION,name:'Local document review',documentType:type.value,sourceType,headers:rows[0],columns:Object.fromEntries(mapping.filter(([,s])=>s.value!=='').map(([k,s])=>[k,Number(s.value)]))});
   const result=previewDocumentRows({rows,template:t}),fields=Object.keys(t.columns),warnings=result.lines.filter(l=>l.warnings.length),g=previewEpoch;
   status(doc,out,'scanner-document-summary',result.lines.length+' rows — review required. '+warnings.length+' with warnings.');
   const filter=label(doc,out,'Warnings only','input','scanner-document-warnings');filter.type='checkbox';
   const prev=button(doc,out,'Previous rows','scanner-document-prev'),next=button(doc,out,'Next rows','scanner-document-next'),range=status(doc,out,'scanner-document-range',''),table=make(doc,out,'table');let page=0;
   const render=()=>{if(closed||g!==previewEpoch)return;const data=filter.checked?warnings:result.lines,first=page*100;prev.disabled=page===0;next.disabled=first+100>=data.length;range.textContent=data.length?'Showing '+(first+1)+'–'+Math.min(first+100,data.length)+' of '+data.length:'No rows to display.';table.replaceChildren();const h=make(doc,table,'tr');for(const f of ['Source row',...fields,'Warnings'])make(doc,h,'th',f);for(const line of data.slice(first,first+100)){const r=make(doc,table,'tr');for(const v of [line.sourceRow,...fields.map(f=>line.values[f]),line.warnings.join(', ')])make(doc,r,'td',v==null?'Unknown':String(v));}};
   // Detached preview elements retain no source outside the current generation.
   prev.addEventListener('click',()=>{if(!closed&&g===previewEpoch&&!prev.disabled){page--;render();}});next.addEventListener('click',()=>{if(!closed&&g===previewEpoch&&!next.disabled){page++;render();}});filter.addEventListener('change',()=>{if(!closed&&g===previewEpoch){page=0;render();}});render();
  }catch(e){message.textContent='Cannot review: '+e.message;}
 });
 return ()=>{if(closed)return;closed=true;reset();input.value='';file.value='';for(const remove of listeners)remove();root.replaceChildren();};
}
export function mountProductScanner({root,get,onSessionInvalidated,releaseOperations=[],localDocumentReview=false}={}){
 if(!root?.ownerDocument||typeof root.replaceChildren!=='function'||typeof root.querySelector!=='function'||typeof get!=='function'||typeof onSessionInvalidated!=='function'||typeof localDocumentReview!=='boolean'||mounted.has(root))throw Error('PROTECTED_HOST_REQUIRED');
 let closed=false,unsubscribe,disposeLookup,disposeDocument;mounted.add(root);
 const close=()=>{if(closed)return;closed=true;try{try{disposeLookup?.();}finally{disposeDocument?.();}}finally{root.replaceChildren();mounted.delete(root);if(typeof unsubscribe==='function')unsubscribe();}};
 try{
  const port=createScannerReadPort({releaseOperations,get:async path=>{if(closed)throw Error('SESSION_REQUIRED');const r=await get(path);if(closed)throw Error('SESSION_REQUIRED');return r;}});
  unsubscribe=onSessionInvalidated(close);if(typeof unsubscribe!=='function')throw Error('SESSION_INVALIDATION_REQUIRED');if(closed){unsubscribe();return Object.freeze({dispose:close});}
  root.replaceChildren();const doc=root.ownerDocument;
  make(doc,root,'h1','Product Scanner');make(doc,root,'p','Protected employee tool — read-only lookup and local review. Product editing, PDF upload, PO writes, and live supplier capture are unavailable.');
  disposeLookup=mountLookup(make(doc,root,'section'),port);
  if(localDocumentReview)disposeDocument=mountLocalReview(make(doc,root,'section'));
  else make(doc,root,'p','Supplier document review is not enabled.');
  return Object.freeze({dispose:close});
 }catch(e){close();throw e;}
}
