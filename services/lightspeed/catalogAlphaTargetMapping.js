// Catalog-owned Core mapTarget callback. No transport, grant, or source admission.
const operations=new Set(['product.read','inventory.read','catalog.productCustomFields']);
const keys=['tenant','environment','location','sourceRef','revision'];
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const sameScope=(a,b)=>keys.every(k=>literal(a?.[k])&&a[k]===b?.[k]);
const target=(r,p,v)=>r?.status==='EXACT_UNIQUE'&&r.complete===true&&r.candidates?.length===1&&r.candidates[0].productId===p&&r.candidates[0].variantId===v;
// readMapping independently verifies a current, unique canonical member/provider
// association in the requested scope. A verified flag is its assertion, not proof
// supplied by this helper. Core/Security still authorize the request and disclosure.
export function createCatalogAlphaTargetMapping({getLookup,readMapping}={}){
 if(typeof getLookup!=='function'||typeof readMapping!=='function')throw TypeError('Trusted Catalog callbacks required');
 return async ({operation,canonicalId,variantId,authority}={})=>{
  if(!operations.has(operation)||!id(canonicalId)||!(variantId===null||id(variantId))||!literal(authority?.binding)||authority.scope?.environment!=='test'||!sameScope(authority.scope,authority.scope))return null;
  const scope=Object.freeze(Object.fromEntries(keys.map(k=>[k,authority.scope[k]])));
  const query=Object.freeze({...scope,productId:canonicalId,variantId});
  try{
   const lookup=await getLookup(scope);
   if(!lookup||!target(lookup.verifySelection(query),canonicalId,variantId))return null;
   const m=await readMapping(Object.freeze({scope,canonicalId,variantId}));
   if(m?.verified!==true||!sameScope(scope,m.scope)||m.canonicalId!==canonicalId||m.variantId!==variantId||!id(m.providerId))return null;
   const providerId=m.providerId;
   const after=await getLookup(scope);
   if(after!==lookup||!target(after.verifySelection(query),canonicalId,variantId))return null;
   return {verified:true,canonicalId,variantId,providerId,revision:scope.revision};
  }catch{return null}
 };
}
