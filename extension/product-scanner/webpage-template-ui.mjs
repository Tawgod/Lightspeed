import {validateWebpageTemplate,previewWebpageTemplate,WEB_TEMPLATE_VERSION,WEB_TEMPLATE_FIELDS,WEB_TEMPLATE_TYPES} from './webpage-template.mjs';
const $=id=>document.getElementById(id);
const fields=new Map(),initial={supplierSku:'.sku',description:'.name',quantity:'.qty',unitCost:'.cost'};
const status=s=>$('web-status').textContent=s;
const clear=()=>$('web-result').textContent='';
let epoch=0;
for(const t of WEB_TEMPLATE_TYPES){const option=document.createElement('option');option.value=t;option.textContent=t.replaceAll('_',' ');$('web-type').append(option);}
$('web-type').value='ORDER_CONFIRMATION';
for(const field of WEB_TEMPLATE_FIELDS){const label=document.createElement('label'),input=document.createElement('input');label.textContent=field+' selector (optional)';input.value=initial[field]||'';input.spellcheck=false;label.append(input);$('web-fields').append(label);fields.set(field,input);}
const current=()=>validateWebpageTemplate({version:WEB_TEMPLATE_VERSION,name:$('web-name').value,documentType:$('web-type').value,hostname:$('web-host').value,pathPrefix:$('web-path').value,rowSelector:$('web-row').value||null,fields:Object.fromEntries([...fields].filter(([,input])=>input.value!=='').map(([field,input])=>[field,input.value]))});
$('web-template-editor').addEventListener('input',()=>{epoch++;clear();});
$('web-template-editor').addEventListener('change',e=>{if(e.target!==$('web-import')){epoch++;clear();}});
$('web-preview').addEventListener('click',()=>{clear();try{const result=previewWebpageTemplate({template:current(),root:$('web-sample'),source:{protocol:'https:',hostname:'supplier.invalid',pathname:'/orders/100'}});$('web-result').textContent=JSON.stringify(result,null,2);status(result.status==='SOURCE_MISMATCH'?'Template saved layout does not match the fictional sample. Live page preview is not connected.':'Preview only — verify every extracted field.');}catch(e){status('Cannot preview: '+e.message);}});
$('web-export').addEventListener('click',()=>{try{const t=current(),url=URL.createObjectURL(new Blob([JSON.stringify(t,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='supplier-webpage-template.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('Webpage template export prepared.');}catch(e){status('Cannot export: '+e.message);}});
$('web-import').addEventListener('change',async()=>{const g=++epoch,f=$('web-import').files[0];clear();if(!f)return;if(f.size>100000){status('Template file too large.');return;}try{const t=validateWebpageTemplate(JSON.parse(await f.text()));if(g!==epoch)return;$('web-name').value=t.name;$('web-type').value=t.documentType;$('web-host').value=t.hostname;$('web-path').value=t.pathPrefix;$('web-row').value=t.rowSelector??'';for(const [key,input] of fields)input.value=t.fields[key]??'';status('Template loaded — preview and verify mappings.');}catch(e){if(g===epoch)status('Cannot import: '+e.message);}});
