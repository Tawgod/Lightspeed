// Local, non-authoritative supplier review. No transport, storage, or matching.
const fields=['name','supplierSku','upc','brand','msrp','cost'];
const literal=v=>typeof v==='string'&&v.trim().length>0&&v.length<=256&&!/[\x00-\x1f\x7f]/.test(v);
const gtin=v=>typeof v==='string'&&/^(?:[0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$/.test(v);
export function prepareSupplierPreview(draft){
 if(!draft||typeof draft.product!=='object'||draft.product===null||!Number.isSafeInteger(draft.candidates)||draft.candidates<0||typeof draft.requiresSelection!=='boolean'||draft.requiresSelection!==(draft.candidates>1)||typeof draft.identifierReviewRequired!=='boolean'||!Array.isArray(draft.identifierEvidence)||draft.identifierEvidence.length>32)throw Error('INVALID_CAPTURE');
 const evidence=draft.identifierEvidence.map(e=>{
  if(!e||typeof e.valid!=='boolean'||!(e.raw===null||typeof e.raw==='string')||e.valid!==gtin(e.raw))throw Error('INVALID_IDENTIFIER_EVIDENCE');
  return Object.freeze({raw:e.raw===null?null:e.raw.slice(0,256),valid:e.valid,truncated:typeof e.raw==='string'&&e.raw.length>256});
 });
 const codes=[...new Set(evidence.filter(e=>e.valid).map(e=>e.raw))];
 const identifierReviewRequired=draft.identifierReviewRequired||evidence.some(e=>!e.valid)||codes.length>1;
 const preview=Object.fromEntries(fields.map(key=>[key,typeof draft.product[key]==='string'?draft.product[key].slice(0,500):'']));
 if(draft.requiresSelection)return Object.freeze({requiresSelection:true,identifierReviewRequired:true,fields:Object.freeze({}),identifierEvidence:Object.freeze([]),identifierProposal:null,authority:'LOCAL_REVIEW_ONLY'});
 const unsubstantiated=!!preview.upc&&(codes.length!==1||preview.upc!==codes[0]);
 if(identifierReviewRequired||codes.length!==1||preview.upc!==codes[0])preview.upc='';
 return Object.freeze({requiresSelection:false,identifierReviewRequired:identifierReviewRequired||unsubstantiated||!!codes.length&&!preview.upc,fields:Object.freeze(preview),identifierEvidence:Object.freeze(evidence),identifierProposal:null,authority:'LOCAL_REVIEW_ONLY'});
}
export function reviewManualIdentifier(preview,{kind,value}={}){
 if(preview?.authority!=='LOCAL_REVIEW_ONLY'||preview.requiresSelection||!literal(value)||!['UPC','EAN','ISBN','GTIN','CUSTOM','SUPPLIER_SKU','MANUFACTURER_PART'].includes(kind))throw Error('EXPLICIT_LOCAL_IDENTIFIER_REQUIRED');
 if(kind==='UPC'&&!/^(?:[0-9]{8}|[0-9]{12})$/.test(value)||kind==='EAN'&&!/^(?:[0-9]{8}|[0-9]{13})$/.test(value)||kind==='GTIN'&&!gtin(value)||kind==='ISBN'&&!/^(?:[0-9]{9}[0-9X]|[0-9]{13})$/.test(value))throw Error('INVALID_IDENTIFIER_FORMAT');
 return Object.freeze({...preview,identifierProposal:Object.freeze({kind,value,verification:'UNVERIFIED_MANUAL_ENTRY'})});
}
