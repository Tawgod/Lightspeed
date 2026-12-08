// Independently release only ready January read operations. This is routing,
// not permission, source admission or an actual-data authorization decision.
const supported=new Set(['catalog.lookup','catalog.name','catalog.selection','product.read','catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields','inventory.read']);
const reference=new Set(['catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields']);
const id=/^[A-Za-z0-9_-]{1,100}$/;
export function createAlphaReleaseScope({operations,routes,protectedReads}={}){
 if(!Array.isArray(operations)||!operations.length||new Set(operations).size!==operations.length||operations.some(op=>!supported.has(op))||!Array.isArray(routes)||typeof protectedReads?.classifyActivity!=='function'||protectedReads.requireFinalAuthority!==true)throw TypeError('Explicit ready read operations and current Security required');
 const requested=new Set(operations),definitions=routes.filter(r=>requested.has(r[0]));
 if(definitions.length!==requested.size)throw TypeError('Unknown or duplicate route');
 if(requested.has('product.read')&&typeof protectedReads.catalogProofIndex?.bindRequest!=='function')throw TypeError('Current product proof required');
 if(operations.some(op=>reference.has(op))&&typeof protectedReads.requestDomains?.createAdapters!=='function')throw TypeError('Current reference proof required');
 if(requested.has('inventory.read')&&(!protectedReads.requestInventory||!protectedReads.composition?.inventoryProjection))throw TypeError('Current inventory proof required');
 return Object.freeze({operations:Object.freeze([...operations]),permits(path){
  if(typeof path!=='string'||!path.startsWith('/api/hc/v1/')||/[\\#\u0000-\u001f\u007f]/.test(path)||/%2f|%5c|%2e/i.test(path.split('?')[0]))return false;
  const actual=path.split('?')[0].slice('/api/hc/v1'.length).split('/');
  return definitions.some(([,pattern])=>{const parts=pattern.split('/');return parts.length===actual.length&&parts.every((p,i)=>p===':id'?id.test(actual[i]):p===actual[i])});
 }});
}
