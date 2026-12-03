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
export function previewWebpageTemplate({template,root,source}){
 const t=validateWebpageTemplate(template);
 const matchingPath=source?.pathname===t.pathPrefix||source?.pathname?.startsWith(t.pathPrefix.endsWith('/')?t.pathPrefix:t.pathPrefix+'/');
 if(source?.protocol!=='https:'||source.hostname!==t.hostname||!matchingPath)return {status:'SOURCE_MISMATCH',requiresReview:true,lines:[]};
 if(!root||typeof root.querySelectorAll!=='function')throw Error('INVALID_ROOT');
 const query=(node,s)=>{try{return node.querySelectorAll(s)}catch{throw Error('INVALID_SELECTOR')}};
 const nodes=t.rowSelector===null?[root]:query(root,t.rowSelector);
 if(nodes.length>2000)return {status:'LIMIT_EXCEEDED',requiresReview:true,lines:[]};
 const lines=[];let total=0;
 const unsafe='input,textarea,select,script,style,iframe,object,embed,[contenteditable],[hidden],[aria-hidden="true"],[inert]';
 for(let i=0;i<nodes.length;i++){
  const values={},warnings=[];
  for(const [field,s] of Object.entries(t.fields)){
   const hits=query(nodes[i],s);
   if(hits.length!==1){values[field]=null;warnings.push(hits.length?'AMBIGUOUS_'+field:'MISSING_'+field);continue}
   const hit=hits[0];
   // Never read form inputs, embedded content, executable or editable regions.
   if(hit.matches?.(unsafe)||hit.closest?.(unsafe)||hit.querySelector?.(unsafe)){values[field]=null;warnings.push('UNSAFE_'+field);continue}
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
