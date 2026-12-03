// Declarative supplier webpage template preview; no arbitrary code, network or Chrome permissions.
// Use only with a locally reviewed document/root and independently approved supplier source.
export const WEB_TEMPLATE_VERSION='hc.scanner.web-template/1';
const types=['PRODUCT_PAGE','PRODUCT_LIST','INVOICE','ORDER_CONFIRMATION','SHIPPING_NOTICE'];
const fields=['name','description','supplierSku','sku','upc','ean','isbn','custom','brand','quantity','unitCost','lineTotal','currency','msrp','mapPrice','weight','supplierName','poReference','invoiceReference','orderReference','tracking'];
export const WEB_TEMPLATE_FIELDS=Object.freeze([...fields]);
export const WEB_TEMPLATE_TYPES=Object.freeze([...types]);
// Deliberately narrow CSS subset: tags, classes, IDs, descendant and child combinators.
// No arbitrary attribute selectors, pseudo classes, selector lists, URLs or executable rules.
const simple='(?:[a-zA-Z][a-zA-Z0-9-]*)?(?:(?:[.#][a-zA-Z_][a-zA-Z0-9_-]*))+|[a-zA-Z][a-zA-Z0-9-]*';
const selectorPattern=new RegExp('^(?:'+simple+')(?: *(?:> *| +)(?:'+simple+'))*$');
const selector=v=>typeof v==='string'&&v.length<=180&&selectorPattern.test(v);
const literal=(v,max)=>typeof v==='string'&&v.length<=max;
const host=v=>literal(v,253)&&/^[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?)+$/.test(v);
const path=v=>literal(v,512)&&v.startsWith('/')&&!/[?#\\\u0000-\u001f\u007f]/.test(v)&&!v.split('/').some(p=>p==='.'||p==='..');
export function validateWebpageTemplate(t){
 if(!t||t.version!==WEB_TEMPLATE_VERSION||!literal(t.name,128)||!t.name.trim()||!types.includes(t.documentType)||!host(t.hostname)||!path(t.pathPrefix)||!(t.rowSelector===null||selector(t.rowSelector))||!t.fields||typeof t.fields!=='object'||Array.isArray(t.fields))throw Error('INVALID_WEB_TEMPLATE');
 const entries=Object.entries(t.fields);
 if(!entries.length||entries.some(([k,v])=>!fields.includes(k)||!selector(v)))throw Error('INVALID_WEB_MAPPING');
 return {version:WEB_TEMPLATE_VERSION,name:t.name,documentType:t.documentType,hostname:t.hostname,pathPrefix:t.pathPrefix,rowSelector:t.rowSelector,fields:Object.fromEntries(entries)};
}
// A click is only a suggestion, never saved or applied without explicit review.
// The caller must supply an already admitted page root and a user-selected element.
const unsafeRegion='input,textarea,select,script,style,iframe,object,embed,[contenteditable],[hidden],[aria-hidden="true"],[inert]';
const unsafeElement=hit=>!!(hit.matches?.(unsafeRegion)||hit.closest?.(unsafeRegion));
const unsafeText=hit=>unsafeElement(hit)||!!hit.querySelector?.(unsafeRegion);
function simpleCandidates(element,{allowId=false}={}){
 const token=x=>typeof x==='string'&&x.length<=64&&/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(x);
 const tag=typeof element.localName==='string'&&/^[a-zA-Z][a-zA-Z0-9-]*$/.test(element.localName)?element.localName:null;
 const classes=Array.from(element.classList??[]).filter(token).slice(0,8);
 const candidates=classes.flatMap(c=>['.'+c,...(tag?[tag+'.'+c]:[])]);
 if(allowId&&token(element.id))candidates.push('#'+element.id);
 if(tag)candidates.push(tag);
 return [...new Set(candidates)].filter(selector);
}
export function suggestWebpageSelection({root,selected,rowSelector=null,mode='field'}={}){
 const unresolved=reason=>({status:'UNRESOLVED',reason,requiresReview:true});
 if(!root||typeof root.querySelectorAll!=='function'||typeof root.contains!=='function'||!selected||selected===root||!root.contains(selected)||!['field','row'].includes(mode)||unsafeElement(selected))return unresolved('UNSAFE_OR_OUTSIDE_ROOT');
 try{
  if(mode==='row'){
   for(const proposed of simpleCandidates(selected)){
    const rows=Array.from(root.querySelectorAll(proposed));
    if(rows.length<2||rows.length>2000||!rows.includes(selected)||rows.some(r=>unsafeElement(r)))continue;
    const rowSet=new Set(rows);let nested=false;
    for(const row of rows){for(let parent=row.parentElement;parent&&parent!==root;parent=parent.parentElement)if(rowSet.has(parent)){nested=true;break;}if(nested)break;}
    if(!nested)return {status:'SUGGESTED',mode,selector:proposed,rowCount:rows.length,requiresReview:true};
   }
   return unresolved('NO_SAFE_REPEATED_ROW');
  }
  if(rowSelector!==null&&!selector(rowSelector))return unresolved('INVALID_ROW_SELECTOR');
  const rows=rowSelector===null?[root]:Array.from(root.querySelectorAll(rowSelector));
  if(!rows.length||rows.length>2000)return unresolved('INVALID_ROW_COUNT');
  const owners=rows.filter(row=>row!==selected&&row.contains(selected));
  if(owners.length!==1||unsafeText(selected)||!literal(selected.textContent,8192)||!selected.textContent.trim())return unresolved('AMBIGUOUS_OR_UNSAFE_FIELD');
  for(const proposed of simpleCandidates(selected,{allowId:rowSelector===null})){
   let valid=true,total=0;
   for(const row of rows){
    const hits=row.querySelectorAll(proposed);
    if(hits.length!==1||unsafeText(hits[0])||!literal(hits[0].textContent,8192)||row===owners[0]&&hits[0]!==selected){valid=false;break;}
    total+=hits[0].textContent.length;if(total>2000000){valid=false;break;}
   }
   if(valid)return {status:'SUGGESTED',mode,selector:proposed,value:selected.textContent,rowCount:rows.length,requiresReview:true};
  }
  return unresolved('NO_UNAMBIGUOUS_SELECTOR');
 }catch{return unresolved('INVALID_SELECTION');}
}
export function previewWebpageTemplate({template,root,source}){
 const t=validateWebpageTemplate(template);
 const matchingPath=source?.pathname===t.pathPrefix||source?.pathname?.startsWith(t.pathPrefix.endsWith('/')?t.pathPrefix:t.pathPrefix+'/');
 if(source?.protocol!=='https:'||source.hostname!==t.hostname||!matchingPath)return {status:'SOURCE_MISMATCH',requiresReview:true,lines:[]};
 if(!root||typeof root.querySelectorAll!=='function')throw Error('INVALID_ROOT');
 const query=(node,s)=>{try{return node.querySelectorAll(s)}catch{throw Error('INVALID_SELECTOR')}};
 const nodes=t.rowSelector===null?[root]:query(root,t.rowSelector);
 if(nodes.length>2000)return {status:'LIMIT_EXCEEDED',requiresReview:true,lines:[]};
 const lines=[];let total=0;
 for(let i=0;i<nodes.length;i++){
  const values={},warnings=[];
  for(const [field,s] of Object.entries(t.fields)){
   const hits=query(nodes[i],s);
   if(hits.length!==1){values[field]=null;warnings.push(hits.length?'AMBIGUOUS_'+field:'MISSING_'+field);continue}
   const hit=hits[0];
   // Never read form inputs, embedded content, executable or editable regions.
   if(unsafeText(hit)){values[field]=null;warnings.push('UNSAFE_'+field);continue}
   const value=hit.textContent;
   if(!literal(value,8192)){values[field]=null;warnings.push('INVALID_'+field);continue}
   total+=value.length;if(total>2000000)return {status:'LIMIT_EXCEEDED',requiresReview:true,lines:[]};
   values[field]=value; // no normalization; presentation and verification are separate
   if(!value.trim())warnings.push('EMPTY_'+field);
  }
  lines.push({sourceRow:i+1,values,warnings});
 }
 return {version:WEB_TEMPLATE_VERSION,status:nodes.length?'REVIEW_REQUIRED':'NO_ROWS',documentType:t.documentType,templateName:t.name,requiresReview:true,lines};
}
