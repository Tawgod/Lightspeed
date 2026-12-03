import {parseDelimited,classifyDocument,suggestColumnMapping,validateIntakeTemplate,previewDocumentRows,validatePdfTextSource,readPdfSelection,previewPdfSelections,DOCUMENT_FIELDS,DOCUMENT_INTAKE_VERSION} from './document-intake.mjs';
const $=id=>document.getElementById(id);
let rows=[],mapping=[],sourceType='TSV',fileName='',epoch=0;
const status=text=>$('intake-status').textContent=text;
const clearPreview=()=>$('preview-output').replaceChildren();
function renderMap(columns={}){
 const container=$('column-map');container.replaceChildren();mapping=[];
 if(!rows.length)return;
 for(const field of DOCUMENT_FIELDS){
  const label=document.createElement('label'),select=document.createElement('select');label.textContent=field;
  const empty=document.createElement('option');empty.value='';empty.textContent='Not mapped';select.append(empty);
  rows[0].forEach((header,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=(i+1)+': '+header;select.append(option);});
  select.value=Object.hasOwn(columns,field)?String(columns[field]):'';
  select.addEventListener('change',clearPreview);label.append(select);container.append(label);mapping.push([field,select]);
 }
}
const delimiter=()=>({tab:'\t',comma:',',semicolon:';'})[$('delimiter').value];
function inspect(){
 clearPreview();rows=[];renderMap();
 try{
  rows=parseDelimited($('source-text').value,{delimiter:delimiter()});if(!rows.length)throw Error('EMPTY_DOCUMENT');
  sourceType=delimiter()==='\t'?'TSV':'CSV';
  const suggestion=classifyDocument({filename:fileName,headers:rows[0],text:$('source-text').value});
  $('document-type').value=suggestion.suggestedType;
  const mapped=suggestColumnMapping(rows[0]);renderMap(mapped.suggestions);status('Detected '+(rows.length-1)+' data rows. Suggested type: '+suggestion.suggestedType+'. Confirm type and suggested mappings. '+mapped.ambiguous.length+' ambiguous field mappings require selection.');
 }catch(e){rows=[];status('Cannot inspect: '+e.message);}
}
function getTemplate(){
 if(!rows.length)throw Error('Inspect a document first.');
 return validateIntakeTemplate({version:DOCUMENT_INTAKE_VERSION,name:$('template-name').value,documentType:$('document-type').value,sourceType,headers:rows[0],columns:Object.fromEntries(mapping.filter(([,s])=>s.value!=='').map(([k,s])=>[k,Number(s.value)]))});
}
function preview(){
 clearPreview();
 try{
  const result=previewDocumentRows({rows,template:getTemplate()});
  const p=document.createElement('p');p.textContent=result.status+' — '+result.lines.length+' extracted rows; review required.';$('preview-output').append(p);
  const table=document.createElement('table'),head=document.createElement('tr'),fields=Object.keys(getTemplate().columns);
  for(const field of ['Row',...fields,'Warnings']){const th=document.createElement('th');th.textContent=field;head.append(th);}table.append(head);
  for(const line of result.lines.slice(0,100)){const tr=document.createElement('tr');for(const value of [line.sourceRow,...fields.map(f=>line.values[f]),line.warnings.join(', ')]){const td=document.createElement('td');td.textContent=value??'Unknown';tr.append(td);}table.append(tr);}
  $('preview-output').append(table);if(result.lines.length>100){const note=document.createElement('p');note.textContent='First 100 rows shown; remaining rows are not reviewed.';$('preview-output').append(note);}
 }catch(e){status('Cannot preview: '+e.message);}
}
$('source-text').addEventListener('input',()=>{epoch++;fileName='';rows=[];renderMap();clearPreview();status('Inspect changed document.');});
$('delimiter').addEventListener('change',()=>{epoch++;rows=[];renderMap();clearPreview();status('Inspect with new separator.');});
$('document-type').addEventListener('change',clearPreview);$('template-name').addEventListener('input',clearPreview);
$('inspect').addEventListener('click',inspect);$('preview').addEventListener('click',preview);
$('document-file').addEventListener('change',async()=>{
 const g=++epoch,f=$('document-file').files[0];if(!f)return;
 rows=[];renderMap();clearPreview();fileName='';$('source-text').value='';
 if(f.size>2000000||!/\.(csv|tsv|txt)$/i.test(f.name)){status('Choose a CSV, TSV or text file under 2 MB.');return;}
 try{const value=await f.text();if(g!==epoch)return;fileName=f.name;$('source-text').value=value;if(/\.csv$/i.test(f.name))$('delimiter').value='comma';if(/\.tsv$/i.test(f.name))$('delimiter').value='tab';inspect();}catch{if(g===epoch)status('File could not be read.');}
});
$('export-template').addEventListener('click',()=>{
 try{const t=getTemplate(),url=URL.createObjectURL(new Blob([JSON.stringify(t,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='supplier-template.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('Template export prepared.');}catch(e){status(e.message);}
});
$('template-import').addEventListener('change',async()=>{
 const g=++epoch,f=$('template-import').files[0];if(!f||f.size>100000)return;
 try{const t=validateIntakeTemplate(JSON.parse(await f.text()));if(g!==epoch)return;if(!rows.length||t.sourceType!==sourceType||t.headers.length!==rows[0].length||!t.headers.every((v,i)=>v===rows[0][i]))throw Error('Inspect matching source layout first.');$('template-name').value=t.name;$('document-type').value=t.documentType;renderMap(t.columns);clearPreview();status('Template loaded. Review and preview mappings.');}catch(e){if(g===epoch)status('Template not loaded: '+e.message);}
});

// Existing extraction output is manually reviewed; no acquisition endpoint or writer.
let pdfSource=null,pdfDraft={},pdfRows=[],pdfEpoch=0;
const pdfStatus=text=>$('pdf-status').textContent=text;
const pdfType=()=>$('pdf-type').value;
const pdfOutput=$('pdf-review-output'),pdfDraftOutput=$('pdf-draft'),pdfPage=$('pdf-page'),pdfText=$('pdf-page-text');
for(const field of DOCUMENT_FIELDS){const option=document.createElement('option');option.value=field;option.textContent=field;$('pdf-field').append(option);}
function renderPdfDraft(){
 pdfDraftOutput.textContent=pdfSource?JSON.stringify(Object.fromEntries(Object.entries(pdfDraft).map(([field,range])=>[field,readPdfSelection(pdfSource,range)])),null,2):'';
}
function renderPdfRows(){
 pdfOutput.textContent='';if(!pdfSource||!pdfRows.length)return;
 try{pdfOutput.textContent=JSON.stringify(previewPdfSelections({source:pdfSource,documentType:pdfType(),rows:pdfRows}),null,2);}catch(e){pdfStatus('Review held: '+e.message);}
}
function renderPdfPage(){
 const page=pdfSource?.pages[Number(pdfPage.value)-1];pdfText.value=page?.text??'';pdfText.setSelectionRange(0,0);
 if(page&&pdfText.value!==page.text){pdfText.value='';pdfStatus('Page display cannot preserve exact source offsets.');}
}
function clearPdf(){pdfSource=null;pdfDraft={};pdfRows=[];pdfPage.replaceChildren();pdfPage.disabled=true;pdfText.value='';$('pdf-type').value='UNKNOWN';renderPdfDraft();renderPdfRows();}
function loadPdf(source){
 clearPdf();if(source?.status==='NO_TEXT_OCR_REQUIRED')throw Error('NO_TEXT_OCR_REQUIRED');pdfSource=validatePdfTextSource(source);
 for(const page of pdfSource.pages){const option=document.createElement('option');option.value=String(page.page);option.textContent='Page '+page.page;pdfPage.append(option);}pdfPage.disabled=false;pdfPage.value='1';renderPdfPage();
 const suggestion=classifyDocument({text:pdfSource.pages.map(p=>p.text.slice(0,800)).join('\n')});pdfStatus('Loaded '+pdfSource.pages.length+' page(s). Suggested type: '+suggestion.suggestedType+'. Confirm type and select exact values. Source digest is supplied, not verified.');
}
$('pdf-example').addEventListener('click',()=>{pdfEpoch++;loadPdf({status:'REVIEW_REQUIRED',sha256:'0'.repeat(64),complete:false,pages:[{page:1,text:'FICTIONAL INVOICE 100\nVendor SKU   Description   Qty   Unit cost\n0001         Model kit     02    12.50\n'},{page:2,text:'FICTIONAL INVOICE 100 (continued)\n0002         Paint set     3     8.00\n'}]});});
$('pdf-file').addEventListener('change',async()=>{
 const g=++pdfEpoch,f=$('pdf-file').files[0];if(!f)return;clearPdf();if(f.size>6100000){pdfStatus('Extraction JSON too large.');return;}
 try{const input=JSON.parse(await f.text());if(g!==pdfEpoch)return;loadPdf(input);}catch(e){if(g===pdfEpoch)pdfStatus('Cannot load PDF text: '+e.message);}
});
pdfPage.addEventListener('change',renderPdfPage);$('pdf-type').addEventListener('change',renderPdfRows);
$('pdf-select').addEventListener('click',()=>{
 try{const page=Number(pdfPage.value),raw=pdfSource?.pages[page-1]?.text;if(typeof raw!=='string'||pdfText.value!==raw)throw Error('LOAD_EXACT_PAGE_TEXT');const range={page,start:pdfText.selectionStart,end:pdfText.selectionEnd};readPdfSelection(pdfSource,range);pdfDraft={...pdfDraft,[$('pdf-field').value]:range};renderPdfDraft();pdfStatus('Field assigned. Review the exact value and page evidence; selecting this field again replaces it.');}catch(e){pdfStatus('Cannot assign: '+e.message);}
});
$('pdf-remove-field').addEventListener('click',()=>{delete pdfDraft[$('pdf-field').value];renderPdfDraft();});
$('pdf-clear-row').addEventListener('click',()=>{pdfDraft={};renderPdfDraft();});
$('pdf-add-row').addEventListener('click',()=>{
 try{const next=[...pdfRows,pdfDraft];previewPdfSelections({source:pdfSource,documentType:pdfType(),rows:next});pdfRows=next;pdfDraft={};renderPdfDraft();renderPdfRows();pdfStatus(pdfRows.length+' local review row(s). No product or PO changes.');}catch(e){pdfStatus('Cannot add row: '+e.message);}
});
$('pdf-remove-last').addEventListener('click',()=>{pdfRows=pdfRows.slice(0,-1);renderPdfRows();pdfStatus(pdfRows.length+' local review row(s).');});
