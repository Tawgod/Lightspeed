// Declarative, server-selected fictional page contract. No code, grants or live data.
const ids=new Set(['timeclock','attendance','inventory','products']);
const keys=['routeId','owner','sourceRevision','mode','columns','rows','controls','hint'];
const bounded=(v,max=160)=>typeof v==='string'&&v.length>0&&v.length<=max;
const strings=(v,max)=>Array.isArray(v)&&v.length<=max&&v.every(x=>bounded(x));
export function validateFixtureMounts(mounts,routes){
 if(!Array.isArray(mounts)||mounts.length>ids.size) throw new Error('Invalid fixture mounts');
 const result=Object.create(null);
 for(const m of mounts){
  if(!m||typeof m!=='object'||Object.keys(m).length!==keys.length||!keys.every(k=>Object.hasOwn(m,k))) throw new Error('Invalid fixture descriptor');
  const route=routes.find(r=>r.id===m.routeId);
  if(!ids.has(m.routeId)||!route||route.status!=='fixture'||route.owner!==m.owner||Object.hasOwn(result,m.routeId)) throw new Error('Unallocated or duplicate fixture mount');
  if(m.mode!=='fictional-only'||typeof m.sourceRevision!=='string'||!/^[0-9a-f]{40}$/.test(m.sourceRevision)) throw new Error('Exact fictional source revision required');
  if(!strings(m.columns,12)||m.columns.length===0||!Array.isArray(m.rows)||m.rows.length>100||!m.rows.every(row=>strings(row,12)&&row.length===m.columns.length)||!strings(m.controls,12)||!bounded(m.hint,500)) throw new Error('Invalid bounded fictional page data');
  result[m.routeId]=Object.freeze({columns:Object.freeze([...m.columns]),rows:Object.freeze(m.rows.map(row=>Object.freeze([...row]))),controls:Object.freeze([...m.controls]),hint:m.hint});
 }
 return Object.freeze(result);
}
