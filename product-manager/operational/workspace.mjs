// Feature-local, session-lifetime UI state. No persistence, authority or mutations.
export const columnLabels=Object.freeze(['Product','Product ID','Variant','Active','Selection','Primary SKU','Retail','Wholesale','Category ID','Brand ID','Identifiers','Detail evidence','Description','Tag IDs','Supplier links']);
const indexes=columnLabels.map((_,i)=>i), fixed=new Set([0,4]);
const fresh=()=>({order:[...indexes],hidden:[],widths:{}});
const key=p=>JSON.stringify([p.productId,p.variantId,p.field]);
const clone=structuredClone;
export function createWorkspace({buildLabelPrintRequest}={}){
 let slot=0;const profiles=Array.from({length:4},(_,i)=>({name:i?'Layout '+i:'Default',...fresh()}));let drafts=new Map();
 const current=()=>profiles[slot];const valid=i=>Number.isInteger(i)&&indexes.includes(i);
 return Object.freeze({
  labelsAvailable:typeof buildLabelPrintRequest==='function',
  prepareLabels(detail,{quantity,startRow,startCol}={}){
   if(typeof buildLabelPrintRequest!=='function')throw Error('Shared Avery adapter unavailable');
   if(drafts.size||!detail?.complete||!detail.sku||!detail.name||detail.retail?.currency!=='USD'||!/^\d{1,12}(?:\.\d{1,2})?$/.test(detail.retail?.amount??''))throw Error('Verified SKU, name and current USD retail required; remove staged proposals first');
   const integer=(v,min,max)=>typeof v==='string'&&/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
   if(!integer(quantity,1,1000)||!integer(startRow,1,10)||!integer(startCol,1,3))throw Error('Enter valid label quantity and starting position');
   const [whole,fraction='']=detail.retail.amount.split('.');
   return buildLabelPrintRequest({sourceId:'SELECTED_PRODUCTS',templateId:'Avery_5960',startRow:Number(startRow),startCol:Number(startCol),items:[{sku:detail.sku,name:detail.name,price:`$${whole}.${fraction.padEnd(2,'0')}`,qty:Number(quantity),soQty:0,customerName:''}]});
  },
  previewIdentifier(detail,{action,kind,existing,value}={}){
   const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\x00-\x1f\x7f]/.test(x);
   if(!detail?.complete||!Array.isArray(detail.identifiers)||!['CUSTOM','UPC','EAN','ISBN'].includes(kind)||!['add','remove','replace'].includes(action))throw Error('Verified identifier collection and editable type required');
   const before=clone(detail.identifiers),matches=before.flatMap((c,i)=>c.kind===kind&&c.value===existing?[i]:[]);
   if(action!=='add'&&(!literal(existing)||matches.length!==1))throw Error('Select one exact existing code');
   if(action!=='remove'&&(!literal(value)||before.some(c=>c.kind===kind&&c.value===value)))throw Error('Enter a new literal code not already present in this collection');
   const after=clone(before);if(action==='remove')after.splice(matches[0],1);else if(action==='replace')after[matches[0]]={kind,value};else after.push({kind,value});
   const p={status:'PREVIEW_ONLY',executionEnabled:false,productId:detail.productId,variantId:detail.variantId,revision:detail.revision,field:'identifiers',original:before,proposed:after,operation:{action,kind,...(action==='add'?{}:{existing}),...(action==='remove'?{}:{value})},globalDuplicateCheck:'UNVERIFIED'};
   const k=key(p),old=drafts.get(k);if(old&&(old.revision!==p.revision||JSON.stringify(old.original)!==JSON.stringify(p.original)))throw Error('STALE_REVISION');if(!old&&drafts.size>=50)throw Error('Too many staged previews; remove one first');drafts.set(k,clone(p));return clone(p);
  },
  layout:()=>clone(current()),profiles:()=>profiles.map(p=>p.name),slot:()=>slot,
  use(i){if(!Number.isInteger(i)||i<0||i>=profiles.length)throw Error('Invalid layout');slot=i;},
  rename(name){if(typeof name!=='string'||!name.trim()||name.trim().length>40)throw Error('Enter a layout name of 1–40 characters');current().name=name.trim();},
  visible(i,on){if(!valid(i)||fixed.has(i))return;const h=new Set(current().hidden);on?h.delete(i):h.add(i);current().hidden=[...h];},
  move(i,step){if(!valid(i)||![1,-1].includes(step))return;const a=current().order,at=a.indexOf(i),to=at+step;if(to<0||to>=a.length)return;[a[at],a[to]]=[a[to],a[at]];},
  width(i,value){if(!valid(i)||!Number.isInteger(value)||value<72||value>360)throw Error('Column width must be 72–360 pixels');current().widths[i]=value;},
  reset(){Object.assign(current(),fresh());},
  // All entries are non-executable observations. Preserve original evidence on
  // restage, even if the user selects another variant with an identical SKU.
  stage(p){if(!p||p.status!=='PREVIEW_ONLY'||p.executionEnabled!==false||!['retail','wholesale'].includes(p.field))throw Error('PREVIEW_NOT_AVAILABLE');const k=key(p),old=drafts.get(k);if(old&&(old.revision!==p.revision||JSON.stringify(old.original)!==JSON.stringify(p.original)))throw Error('STALE_REVISION');if(!old&&drafts.size>=50)throw Error('Too many staged previews; remove one first');drafts.set(k,clone(p));},
  remove(p){drafts.delete(key(p));},
  list:()=>[...drafts.values()].map(p=>clone(p)),clear(){drafts.clear();}
 });
}
