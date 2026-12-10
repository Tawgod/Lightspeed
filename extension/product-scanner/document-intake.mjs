// Pure document intake preview. No provider, persistence, network, OCR or reconciliation.
// Scanner and Ordering may reuse this module; Purchasing owns authoritative evidence.
const TYPES=['PRODUCT_LIST','INVOICE','ORDER_CONFIRMATION','SHIPPING_NOTICE','UNKNOWN'];
const FIELDS=['supplierSku','sku','upc','ean','isbn','custom','description','quantity','unitCost','lineTotal','currency','poReference','invoiceReference','orderReference','tracking','name','brand','category','msrp','mapPrice','retail','sourceUrl','imageUrl','weight','weightUnit','length','width','height','dimensionsUnit'];
const MAX_ROWS=2000,MAX_COLUMNS=128,MAX_CELL=8192,MAX_TEXT=2000000;
const literal=v=>typeof v==='string'&&v.length<=MAX_CELL;
const nonblank=v=>literal(v)&&v.trim().length>0;
export const DOCUMENT_INTAKE_VERSION='hc.scanner.intake/1';
export const DOCUMENT_FIELDS=Object.freeze([...FIELDS]);
export function classifyDocument({filename='',text='',headers=[]}={}){
 const sample=[filename,text.slice(0,16000),...headers].join(' ').toLowerCase();
 const hits=[];
 if(/\binvoice\b|\bbill(?:ed|ing)\b/.test(sample))hits.push('INVOICE');
 if(/\border confirmation\b|\border acknowledgment\b|\border acknowledgement\b/.test(sample))hits.push('ORDER_CONFIRMATION');
 if(/\bshipping notice\b|\bshipment confirmation\b|\btracking number\b/.test(sample))hits.push('SHIPPING_NOTICE');
 if(/\bproduct list\b|\bprice list\b|\bcatalog(?:ue)?\b/.test(sample))hits.push('PRODUCT_LIST');
 return {suggestedType:hits.length===1?hits[0]:'UNKNOWN',candidates:hits,requiresReview:true};
}
// RFC4180-style quoted delimited strings; literal cells, no formula execution.
export function parseDelimited(text,{delimiter=','}={}){
 if(typeof text!=='string'||text.length>MAX_TEXT||![',','\t',';'].includes(delimiter))throw Error('INVALID_INPUT');
 // Consume only the stream-opening UTF-8 BOM, not embedded cell characters.
 if(text.charCodeAt(0)===0xfeff)text=text.slice(1);
 const rows=[];let row=[],cell='',quoted=false,closed=false;
 const pushCell=()=>{if(cell.length>MAX_CELL||row.length>=MAX_COLUMNS)throw Error('LIMIT_EXCEEDED');row.push(cell);cell='';closed=false};
 const pushRow=()=>{pushCell();if(rows.length>=MAX_ROWS+1)throw Error('LIMIT_EXCEEDED');rows.push(row);row=[]};
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(quoted){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=ch;continue}
  if(ch===delimiter){pushCell();continue}
  if(ch==='\r'||ch==='\n'){if(ch==='\r'&&text[i+1]==='\n')i++;pushRow();continue}
  if(closed)throw Error('INVALID_QUOTE');
  if(ch==='"'){if(cell!=='')throw Error('INVALID_QUOTE');quoted=true}else cell+=ch;
 }
 if(quoted)throw Error('INVALID_QUOTE');
 if(row.length||cell!==''||closed)pushRow();
 return rows;
}
// Explicit index mapping; duplicate headers never silently select a column.
export function validateIntakeTemplate(template){
 if(!template||template.version!==DOCUMENT_INTAKE_VERSION||!nonblank(template.name)||!TYPES.includes(template.documentType)||template.documentType==='UNKNOWN'||!['CSV','TSV','TABLE'].includes(template.sourceType)||!Array.isArray(template.headers)||template.headers.length<1||template.headers.length>MAX_COLUMNS||!template.headers.every(literal)||!template.columns||typeof template.columns!=='object'||Array.isArray(template.columns))throw Error('INVALID_TEMPLATE');
 const entries=Object.entries(template.columns);
 if(!entries.length||entries.some(([k,i])=>!FIELDS.includes(k)||!Number.isInteger(i)||i<0||i>=template.headers.length))throw Error('INVALID_MAPPING');
 if(new Set(entries.map(([,i])=>i)).size!==entries.length)throw Error('AMBIGUOUS_MAPPING');
 return {version:DOCUMENT_INTAKE_VERSION,name:template.name,documentType:template.documentType,sourceType:template.sourceType,headers:[...template.headers],columns:Object.fromEntries(entries)};
}
export function previewDocumentRows({rows,template}){
 const t=validateIntakeTemplate(template);
 if(!Array.isArray(rows)||rows.length<1||rows.length>MAX_ROWS+1)throw Error('INVALID_ROWS');
 let total=0;
 for(const row of rows){
  if(!Array.isArray(row)||row.length>MAX_COLUMNS)throw Error('INVALID_ROWS');
  for(const cell of row){
   if(!literal(cell))throw Error('INVALID_ROWS');
   total+=cell.length;if(total>MAX_TEXT)throw Error('LIMIT_EXCEEDED');
  }
 }
 if(rows[0].length!==t.headers.length||!rows[0].every((v,i)=>v===t.headers[i]))return {status:'TEMPLATE_MISMATCH',requiresReview:true,lines:[]};
 const lines=[];
 for(let i=1;i<rows.length;i++){
  const cells=rows[i];if(cells.every(v=>v===''))continue;
  const warnings=[];
  if(cells.length!==t.headers.length)warnings.push('COLUMN_COUNT_MISMATCH');
  const values=Object.fromEntries(Object.entries(t.columns).map(([k,j])=>[k,cells[j]??null]));
  for(const key of ['quantity','unitCost','lineTotal'])if(Object.hasOwn(values,key)&&(!nonblank(values[key])||!/^\d+(?:\.\d+)?$/.test(values[key])))warnings.push('REVIEW_'+key);
  if(!['supplierSku','sku','upc','ean','isbn','custom'].some(k=>nonblank(values[k])))warnings.push('IDENTIFIER_UNRESOLVED');
  if(Object.values(values).some(v=>typeof v==='string'&&/^[\t\r\n ]*[=+\-@]/.test(v)))warnings.push('FORMULA_LIKE_TEXT');
  const mapped=new Set(Object.values(t.columns));
  const additionalSourceFields=[];
  for(let columnIndex=0;columnIndex<cells.length;columnIndex++){
   if(!mapped.has(columnIndex))additionalSourceFields.push({sourceRow:i+1,columnIndex,label:t.headers[columnIndex]??'',value:cells[columnIndex]});
  }
  if(additionalSourceFields.some(f=>/^[\t\r\n ]*[=+\-@]/.test(f.value))&&!warnings.includes('FORMULA_LIKE_TEXT'))warnings.push('FORMULA_LIKE_TEXT');
  lines.push({sourceRow:i+1,values,additionalSourceFields,warnings});
 }
 return {version:DOCUMENT_INTAKE_VERSION,status:'REVIEW_REQUIRED',documentType:t.documentType,templateName:t.name,requiresReview:true,lines};
}

// Header heuristics only. Suggestions never choose a column when multiple aliases match.
export function suggestColumnMapping(headers){
 if(!Array.isArray(headers)||headers.length>MAX_COLUMNS||!headers.every(literal))throw Error('INVALID_HEADERS');
 const aliases={supplierSku:['supplier sku','vendor sku','item number','item no','supplier item number'],sku:['sku','product sku'],upc:['upc','barcode','upc code'],ean:['ean','ean code'],isbn:['isbn','isbn 13'],custom:['custom code','custom identifier'],description:['description','product description','item description','product name'],quantity:['quantity','qty','invoiced qty','ordered qty'],unitCost:['unit cost','unit price','cost each'],lineTotal:['line total','extended cost','extended price'],currency:['currency'],poReference:['po number','po reference','purchase order'],invoiceReference:['invoice number','invoice no'],orderReference:['order number','order reference'],tracking:['tracking number','tracking'],name:['name','item name'],brand:['brand','manufacturer','manufacturer name'],category:['category','product category'],msrp:['msrp','suggested retail price'],mapPrice:['map','map price'],retail:['retail','retail price'],sourceUrl:['source url','product url'],imageUrl:['image url'],weight:['weight'],weightUnit:['weight unit'],length:['length'],width:['width'],height:['height'],dimensionsUnit:['dimensions unit','dimension unit']};
 const normalized=headers.map(h=>h.toLowerCase().trim().replace(/[._-]+/g,' ').replace(/\s+/g,' '));
 const suggestions={},ambiguous=[];
 for(const [field,names] of Object.entries(aliases)){
  const hits=normalized.flatMap((h,i)=>names.includes(h)?[i]:[]);
  if(hits.length===1)suggestions[field]=hits[0];
  else if(hits.length>1)ambiguous.push({field,columns:hits});
 }
 return {suggestions,ambiguous,requiresReview:true};
}

// Review the existing bounded PDF extractor's page evidence, not raw PDF bytes.
// The supplied digest is evidence only: this consumer cannot verify the original PDF.
export function validatePdfTextSource(source){
 if(!source||source.status!=='REVIEW_REQUIRED'||source.complete!==false||typeof source.sha256!=='string'||!/^[a-f0-9]{64}$/.test(source.sha256)||!Array.isArray(source.pages)||source.pages.length<1||source.pages.length>20)throw Error('INVALID_PDF_TEXT_SOURCE');
 let bytes=0;const pages=[];
 for(let i=0;i<source.pages.length;i++){
  const p=source.pages[i];if(!p||p.page!==i+1||typeof p.text!=='string'||p.text.length>1000000)throw Error('INVALID_PDF_PAGE');
  bytes+=new TextEncoder().encode(p.text).length;if(bytes>1000000)throw Error('LIMIT_EXCEEDED');
  pages.push({page:p.page,text:p.text});
 }
 if(!pages.some(p=>p.text.trim()))throw Error('NO_TEXT_OCR_REQUIRED');
 return {status:'REVIEW_REQUIRED',sha256:source.sha256,pages,complete:false};
}
function pdfSelection(source,selection){
 if(!selection||Object.keys(selection).length!==3||!['page','start','end'].every(k=>Object.hasOwn(selection,k)&&Number.isInteger(selection[k])))throw Error('INVALID_PDF_SELECTION');
 const {page,start,end}=selection,text=source.pages[page-1]?.text;
 if(typeof text!=='string'||start<0||end<=start||end>text.length||end-start>MAX_CELL)throw Error('INVALID_PDF_SELECTION');
 // DOM selection offsets are UTF-16 code units; do not split a surrogate pair.
 if((start>0&&/[\uDC00-\uDFFF]/.test(text[start]))||(end<text.length&&/[\uDC00-\uDFFF]/.test(text[end])))throw Error('INVALID_PDF_SELECTION');
 const value=text.slice(start,end);if(!value.trim())throw Error('EMPTY_PDF_SELECTION');
 return {value,evidence:{page,start,end}};
}
export function readPdfSelection(source,selection){return pdfSelection(validatePdfTextSource(source),selection);}
export function previewPdfSelections({source,documentType,rows}){
 const verified=validatePdfTextSource(source);
 if(!TYPES.includes(documentType)||documentType==='UNKNOWN')throw Error('CONFIRM_DOCUMENT_TYPE');
 if(!Array.isArray(rows)||rows.length<1||rows.length>MAX_ROWS)throw Error('INVALID_ROWS');
 let total=0;const lines=[],seen=new Set();
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||!Object.keys(row).length||Object.keys(row).some(k=>!FIELDS.includes(k)))throw Error('INVALID_MAPPING');
  const values={},evidence={},warnings=[];
  for(const [field,selection] of Object.entries(row)){
   const picked=pdfSelection(verified,selection);values[field]=picked.value;evidence[field]=picked.evidence;total+=picked.value.length;if(total>MAX_TEXT)throw Error('LIMIT_EXCEEDED');
   const key=JSON.stringify(picked.evidence);if(seen.has(key)&&!warnings.includes('REUSED_SOURCE_SELECTION'))warnings.push('REUSED_SOURCE_SELECTION');seen.add(key);
  }
  for(const key of ['quantity','unitCost','lineTotal'])if(Object.hasOwn(values,key)&&(!nonblank(values[key])||!/^\d+(?:\.\d+)?$/.test(values[key])))warnings.push('REVIEW_'+key);
  if(!['supplierSku','sku','upc','ean','isbn','custom'].some(k=>nonblank(values[k])))warnings.push('IDENTIFIER_UNRESOLVED');
  if(Object.values(values).some(v=>/^[\t\r\n ]*[=+\-@]/.test(v)))warnings.push('FORMULA_LIKE_TEXT');
  if(new Set(Object.values(evidence).map(e=>e.page)).size>1)warnings.push('MULTI_PAGE_ROW_REVIEW');
  lines.push({sourceRow:lines.length+1,values,evidence,warnings});
 }
 return {version:DOCUMENT_INTAKE_VERSION,status:'REVIEW_REQUIRED',sourceType:'PDF_TEXT',sourceSha256:verified.sha256,documentType,requiresReview:true,complete:false,lines};
}
