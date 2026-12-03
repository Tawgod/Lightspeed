import {validateWebpageTemplate,previewWebpageTemplate,suggestWebpageSelection,WEB_TEMPLATE_VERSION,WEB_TEMPLATE_FIELDS,WEB_TEMPLATE_TYPES} from './webpage-template.mjs';
const $=id=>document.getElementById(id);
const fields=new Map(),initial={supplierSku:'.sku',description:'.name',quantity:'.qty',unitCost:'.cost'};
const status=s=>$('web-status').textContent=s;
const clear=()=>$('web-result').textContent='';
let epoch=0,armed=false,pending=null;
const teaching=$('web-teach-target'),applyTeach=$('web-apply-teach'),teachReview=$('web-teach-review'),sample=$('web-sample');
const cancelTeach=()=>{armed=false;pending=null;applyTeach.disabled=true;teachReview.textContent='';};
for(const [value,label] of [['__row__','Repeated row container'],...WEB_TEMPLATE_FIELDS.map(f=>[f,f])]){const option=document.createElement('option');option.value=value;option.textContent=label;teaching.append(option);}
teaching.value='supplierSku';
for(const t of WEB_TEMPLATE_TYPES){const option=document.createElement('option');option.value=t;option.textContent=t.replaceAll('_',' ');$('web-type').append(option);}
$('web-type').value='ORDER_CONFIRMATION';
for(const field of WEB_TEMPLATE_FIELDS){const label=document.createElement('label'),input=document.createElement('input');label.textContent=field+' selector (optional)';input.value=initial[field]||'';input.spellcheck=false;label.append(input);$('web-fields').append(label);fields.set(field,input);}
const current=()=>validateWebpageTemplate({version:WEB_TEMPLATE_VERSION,name:$('web-name').value,documentType:$('web-type').value,hostname:$('web-host').value,pathPrefix:$('web-path').value,rowSelector:$('web-row').value||null,fields:Object.fromEntries([...fields].filter(([,input])=>input.value!=='').map(([field,input])=>[field,input.value]))});
$('web-template-editor').addEventListener('input',()=>{epoch++;clear();cancelTeach();});
$('web-template-editor').addEventListener('change',e=>{if(e.target!==$('web-import')){epoch++;clear();cancelTeach();}});
$('web-teach').addEventListener('click',()=>{epoch++;cancelTeach();armed=true;sample.closest('details').open=true;status('Click the '+(teaching.value==='__row__'?'repeated row container':'field value')+' in the fictional sample.');});
const suggest=(selected,target)=>suggestWebpageSelection({root:sample,selected,rowSelector:$('web-row').value||null,mode:target==='__row__'?'row':'field'});
sample.addEventListener('click',e=>{
 if(!armed)return;e.preventDefault();armed=false;const target=teaching.value,selected=e.target,result=suggest(selected,target);
 if(result.status!=='SUGGESTED'){status('No safe unique selector: '+result.reason+'. Select another element or enter a selector manually.');return;}
 pending={target,selected,result,epoch};applyTeach.disabled=false;teachReview.textContent='Suggested selector: '+result.selector+'\nMatching rows: '+result.rowCount+(result.mode==='field'?'\nExact sample value: '+JSON.stringify(result.value):'');status('Review the suggestion, then apply it if correct.');
});
applyTeach.addEventListener('click',()=>{
 if(!pending)return;const {target,selected,result,epoch:originalEpoch}=pending;
 const fresh=suggest(selected,target);
 if(originalEpoch!==epoch||target!==teaching.value||JSON.stringify(fresh)!==JSON.stringify(result)){cancelTeach();status('Selection changed. Teach the selector again.');return;}
 if(target==='__row__')$('web-row').value=result.selector;else fields.get(target).value=result.selector;
 epoch++;clear();cancelTeach();status('Selector applied locally. Preview and verify all mapped rows.');
});
$('web-preview').addEventListener('click',()=>{clear();try{const result=previewWebpageTemplate({template:current(),root:$('web-sample'),source:{protocol:'https:',hostname:'supplier.invalid',pathname:'/orders/100'}});$('web-result').textContent=JSON.stringify(result,null,2);status(result.status==='SOURCE_MISMATCH'?'Template saved layout does not match the fictional sample. Live page preview is not connected.':'Preview only — verify every extracted field.');}catch(e){status('Cannot preview: '+e.message);}});
$('web-export').addEventListener('click',()=>{try{const t=current(),url=URL.createObjectURL(new Blob([JSON.stringify(t,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='supplier-webpage-template.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('Webpage template export prepared.');}catch(e){status('Cannot export: '+e.message);}});
$('web-import').addEventListener('change',async()=>{const g=++epoch,f=$('web-import').files[0];clear();cancelTeach();if(!f)return;if(f.size>100000){status('Template file too large.');return;}try{const t=validateWebpageTemplate(JSON.parse(await f.text()));if(g!==epoch)return;$('web-name').value=t.name;$('web-type').value=t.documentType;$('web-host').value=t.hostname;$('web-path').value=t.pathPrefix;$('web-row').value=t.rowSelector??'';for(const [key,input] of fields)input.value=t.fields[key]??'';status('Template loaded — preview and verify mappings.');}catch(e){if(g===epoch)status('Cannot import: '+e.message);}});
