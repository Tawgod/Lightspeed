// Feature-local, session-lifetime UI state. No persistence, authority or mutations.
export const columnLabels=Object.freeze(['Product','Product ID','Variant','Active','Selection','Primary SKU','Retail','Wholesale','Category ID','Brand ID','Identifiers','Detail evidence','Description','Tag IDs','Supplier links']);
const indexes=columnLabels.map((_,i)=>i), fixed=new Set([0,4]);
const fresh=()=>({order:[...indexes],hidden:[],widths:{}});
const key=p=>JSON.stringify([p.productId,p.variantId,p.field]);
const clone=structuredClone;
export function createWorkspace({buildLabelPrintRequest}={}){
 let slot=0;const profiles=Array.from({length:4},(_,i)=>({name:i?'Layout '+i:'Default',...fresh()}));let drafts=new Map(),labelQueue=new Map(),creation=null,bulk=null;
 const current=()=>profiles[slot];const valid=i=>Number.isInteger(i)&&indexes.includes(i);
 const integer=(v,min,max)=>typeof v==='string'&&/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
 function item(d,quantity){if(!d?.complete||!d.sku||!d.name||d.retail?.currency!=='USD'||!/^\d{1,12}(?:\.\d{1,2})?$/.test(d.retail?.amount??'')||!integer(quantity,1,1000))throw Error('Verified SKU, name, current USD retail and valid quantity required');const [whole,fraction='']=d.retail.amount.split('.');return {sku:d.sku,name:d.name,price:`$${whole}.${fraction.padEnd(2,'0')}`,qty:Number(quantity),soQty:0,customerName:''};}
 function prepare(rows,{startRow,startCol}={}){if(typeof buildLabelPrintRequest!=='function')throw Error('Shared Avery adapter unavailable');if(drafts.size||creation||bulk)throw Error('Remove staged proposals first');if(!integer(startRow,1,10)||!integer(startCol,1,3))throw Error('Enter valid starting position');const items=rows.map(d=>item(d,d.quantity));return buildLabelPrintRequest({sourceId:'SELECTED_PRODUCTS',templateId:'Avery_5960',startRow:Number(startRow),startCol:Number(startCol),items});}
 return Object.freeze({
  // A proposed new product has no canonical ID yet. Only the shared host may allocate
  // and independently admit its target and immutable M12 stage/approval.
  previewCreation({name,sku,retail}={}){
   if(bulk)throw Error('Discard the bulk preview first');
   const text=v=>typeof v==='string'&&v.length>0&&v.length<=256&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
   if(!text(name)||!text(sku)||typeof retail!=='string'||retail!==''&&!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(retail))throw Error('Enter a literal name, SKU and optional valid retail price');
   creation={status:'PREVIEW_ONLY',executionEnabled:false,operation:'create',desired:{name,sku,...(retail===''?{}:{retail})},target:'UNALLOCATED',duplicateCheck:'UNVERIFIED',priceBasis:'UNVERIFIED'};return clone(creation);
  },
  creation:()=>clone(creation),discardCreation(){creation=null;},
  labelsAvailable:typeof buildLabelPrintRequest==='function',
  prepareLabels(detail,{quantity,startRow,startCol}={}){
   return prepare([{...detail,quantity}],{startRow,startCol});
  },
  queueLabel(detail,quantity){
   if(typeof buildLabelPrintRequest!=='function'||drafts.size||creation||bulk)throw Error('Shared Avery adapter and no staged proposals required');
   item(detail,quantity);const k=JSON.stringify([detail.productId,detail.variantId]);if(!labelQueue.has(k)&&labelQueue.size>=50)throw Error('Maximum 50 selected products');
   // An explicit requeue replaces this exact target and quantity, not a SKU match.
   if([...labelQueue].some(([key,t])=>key!==k&&t.sku===detail.sku))throw Error('Same SKU on distinct selected variants; label identity is ambiguous');const next=new Map(labelQueue);const {productId,variantId,revision,observedAt,complete,sku,name,retail}=detail;next.set(k,clone({productId,variantId,revision,observedAt,complete,sku,name,retail,quantity}));if([...next.values()].reduce((n,x)=>n+Number(x.quantity),0)>1000)throw Error('Maximum 1000 labels per request');labelQueue=next;
  },
  labelList:()=>[...labelQueue.values()].map(x=>clone(x)),
  removeLabel(t){labelQueue.delete(JSON.stringify([t.productId,t.variantId]));},
  prepareLabelBatch(checked,position){
   if(!Array.isArray(checked)||checked.length!==labelQueue.size||checked.some((d,i)=>{const q=[...labelQueue.values()][i];return d.productId!==q.productId||d.variantId!==q.variantId||d.revision!==q.revision||d.observedAt<q.observedAt||d.sku!==q.sku||d.name!==q.name||JSON.stringify(d.retail)!==JSON.stringify(q.retail)||d.quantity!==q.quantity;}))throw Error('Label queue changed; prepare again');
   return prepare(checked,position);
  },
  previewIdentifier(detail,{action,kind,existing,value}={}){
   if(bulk)throw Error('Discard the bulk preview first');
   const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\x00-\x1f\x7f]/.test(x);
   if(!detail?.complete||!Array.isArray(detail.identifiers)||!['CUSTOM','UPC','EAN','ISBN'].includes(kind)||!['add','remove','replace'].includes(action))throw Error('Verified identifier collection and editable type required');
   const before=clone(detail.identifiers),matches=before.flatMap((c,i)=>c.kind===kind&&c.value===existing?[i]:[]);
   if(action!=='add'&&(!literal(existing)||matches.length!==1))throw Error('Select one exact existing code');
   if(action!=='remove'&&(!literal(value)||before.some(c=>c.kind===kind&&c.value===value)))throw Error('Enter a new literal code not already present in this collection');
   const after=clone(before);if(action==='remove')after.splice(matches[0],1);else if(action==='replace')after[matches[0]]={kind,value};else after.push({kind,value});
   const p={status:'PREVIEW_ONLY',executionEnabled:false,productId:detail.productId,variantId:detail.variantId,revision:detail.revision,observedAt:detail.observedAt,field:'identifiers',original:before,proposed:after,operation:{action,kind,...(action==='add'?{}:{existing}),...(action==='remove'?{}:{value})},globalDuplicateCheck:'UNVERIFIED'};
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
  stage(p){if(bulk)throw Error('Discard the bulk preview first');if(!p||p.status!=='PREVIEW_ONLY'||p.executionEnabled!==false||!['retail','wholesale','name','sku'].includes(p.field))throw Error('PREVIEW_NOT_AVAILABLE');const k=key(p),old=drafts.get(k);if(old&&(old.revision!==p.revision||JSON.stringify(old.original)!==JSON.stringify(p.original)||p.field==='wholesale'&&JSON.stringify(old.originalSupplierLinks)!==JSON.stringify(p.originalSupplierLinks)))throw Error('STALE_REVISION');if(!old&&drafts.size>=50)throw Error('Too many staged previews; remove one first');drafts.set(k,clone(old?{...p,observedAt:old.observedAt}:p));},
  remove(p){drafts.delete(key(p));},
  list:()=>[...drafts.values()].map(p=>clone(p)),
  hasProposals:()=>!!(drafts.size||creation||bulk),bulk:()=>clone(bulk),discardBulk(){bulk=null;},
  setBulk(review){if(drafts.size||creation||review?.status!=='BULK_PREVIEW_ONLY'||review.executionEnabled!==false||!Array.isArray(review.items)||!review.items.length||review.items.length>20||!['retail','wholesale'].includes(review.field)||review.items.some(p=>!['PREVIEW_ONLY','UNCHANGED'].includes(p.status)||p.executionEnabled!==false||p.field!==review.field||p.revision!==review.revision))throw Error('INVALID_BULK_PREVIEW');bulk=clone(review);return clone(bulk);},
  clear(){drafts.clear();labelQueue.clear();creation=bulk=null;}
 });
}
