// Scanner UI consumer only: injected shared Catalog operations, no transport or auth.
export function createScannerLookup({resolve,verifySelection}){
 let generation=0, state={status:'IDLE',candidates:[],selected:null};
 const reset=()=>{generation++;state={status:'IDLE',candidates:[],selected:null};return state};
 const same=(a,b)=>a.productId===b.productId&&a.variantId===b.variantId;
 const valid=x=>x&&typeof x.productId==='string'&&x.productId.length>0&&Object.hasOwn(x,'variantId')&&(x.variantId===null||typeof x.variantId==='string'&&x.variantId.length>0)&&typeof x.name==='string'&&typeof x.active==='boolean';
 const scopeKeys=['tenant','environment','location','sourceRef','revision'];
 const scoped=(a,b)=>scopeKeys.every(k=>typeof a?.[k]==='string'&&a[k]===b?.[k]);
 async function search(value,kind=null){
  const g=++generation;state={status:'LOADING',candidates:[],selected:null};
  if(typeof value!=='string'||!value.trim()||value.length>256||/[\u0000-\u001f\u007f]/u.test(value)){state={status:'INVALID',candidates:[],selected:null};return state}
  try{
   const r=await resolve({value,kind});
   if(g!==generation)return null;
   if(!r||!Array.isArray(r.candidates)||!r.candidates.every(valid)||!scoped(r.scope,r.scope))throw Error('invalid lookup');
   const candidates=r.candidates.map(x=>({...x}));
   const distinct=new Set(candidates.map(x=>JSON.stringify([x.productId,x.variantId]))).size===candidates.length;
   if(!distinct)throw Error('duplicate targets');
   const status=r.complete!==true?'INCOMPLETE':r.status==='EXACT_UNIQUE'&&candidates.length===1?'EXACT_UNIQUE':r.status==='AMBIGUOUS'&&candidates.length>1?'AMBIGUOUS':r.status==='NO_MATCH'&&candidates.length===0?'NO_MATCH':'INCOMPLETE';
   state={status,candidates,selected:null,scope:{...r.scope}};
   if(status==='EXACT_UNIQUE')return select(candidates[0]);
   return state;
  }catch{if(g!==generation)return null;state={status:'UNAVAILABLE',candidates:[],selected:null};return state}
 }
 async function select(target){
  if(!['EXACT_UNIQUE','AMBIGUOUS','SELECTED','INACTIVE'].includes(state.status)||!state.candidates.some(x=>same(x,target)))return null;
  const g=++generation, previous=state;state={...previous,status:'VERIFYING',selected:null};
  try{
   const r=await verifySelection({productId:target.productId,variantId:target.variantId,scope:previous.scope});
   if(g!==generation)return null;
   if(r?.complete!==true||r.status!=='EXACT_UNIQUE'||!scoped(previous.scope,r.scope)||r.candidates?.length!==1||!valid(r.candidates[0])||!same(target,r.candidates[0])){state={...previous,status:'INCOMPLETE',selected:null};return state}
   const selected={...r.candidates[0]};
   state={...previous,status:selected.active?'SELECTED':'INACTIVE',selected:selected.active?selected:null};return state;
  }catch{if(g!==generation)return null;state={...previous,status:'UNAVAILABLE',selected:null};return state}
 }
 return Object.freeze({search,select,reset});
}
