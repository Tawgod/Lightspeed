// Isolated adapter for the existing shared Security session policy.
// Selects an already resolved tool-specific policy; does not issue grants.
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const names=x=>Array.isArray(x)&&x.length<=500&&x.every(label)&&new Set(x).size===x.length;
export function selectHcToolPolicySnapshot(snapshot,tool){
 try{
  if(!exact(snapshot,['revision','tools','operations','policy'])||!label(snapshot.revision)||!names(snapshot.tools)||!names(snapshot.operations)||!exact(snapshot.policy,['toolPolicies'])||!plain(snapshot.policy.toolPolicies)||!label(tool))return {status:'UNAVAILABLE'};
  const entries=snapshot.policy.toolPolicies;
  if(Object.keys(entries).length!==snapshot.tools.length||!snapshot.tools.every(k=>Object.hasOwn(entries,k)))return {status:'UNAVAILABLE'};
  const union=new Set();
  for(const t of snapshot.tools){
   const p=entries[t];
   if(!exact(p,['operations','policy'])||!names(p.operations)||!plain(p.policy)||p.operations.some(op=>!snapshot.operations.includes(op)))return {status:'UNAVAILABLE'};
   for(const op of p.operations)union.add(op);
  }
  if(union.size!==snapshot.operations.length)return {status:'UNAVAILABLE'};
  if(!snapshot.tools.includes(tool))return {status:'DENIED'};
  const p=entries[tool];
  return {status:'SELECTED',snapshot:structuredClone({revision:snapshot.revision,tools:[tool],operations:p.operations,policy:p.policy})};
 }catch{return {status:'UNAVAILABLE'};}
}
