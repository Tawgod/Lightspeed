// Shared PM/Scanner/Purchasing draft checkpoint repository candidate.
// Inject existing pg Pool and owner-local authorization. No provider writes.
// Scope and employee identity MUST come from the trusted shared session, not browser input.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const fail=x=>{throw Error(x)};
const allowedFields=new Set(['name','sku','description','retail','brandId','categoryId','supplierCode','supplierCost','identifiers','tagIds','weight','dimensions','active']);
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>plain(x)&&Object.keys(x).every(k=>keys.includes(k));
const text=(x,n)=>typeof x==='string'&&x.length<=n;
const pair=x=>id(x?.productId)&&(x.variantId===null||id(x.variantId));
const key=x=>JSON.stringify([x.productId,x.variantId]);
function safeValue(x,depth=0){
 if(depth>6)return false;
 if(x===null||typeof x==='boolean'||text(x,8192))return true;
 if(Array.isArray(x))return x.length<=500&&x.every(y=>safeValue(y,depth+1));
 return plain(x)&&Object.keys(x).length<=64&&Object.entries(x).every(([k,v])=>/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k)&&!['constructor','prototype','authorization','token','password','pin','secret','cookie','session','credentials'].includes(k.toLowerCase())&&safeValue(v,depth+1));
}
export function validateWorkspaceSnapshot(x){
 if(!exact(x,['version','sources','products','changes','selection','layoutId','invoiceLines'])||x.version!=='hc.edit-workspace/1'||!Array.isArray(x.sources)||x.sources.length>100||!Array.isArray(x.products)||x.products.length>10000||!Array.isArray(x.changes)||x.changes.length>30000||!Array.isArray(x.selection)||!Array.isArray(x.invoiceLines)||x.invoiceLines.length>10000||!(x.layoutId===null||id(x.layoutId)))fail('INVALID_WORKSPACE');
 const products=new Map(),changes=new Set(),lines=new Set(),selected=new Set();
 for(const s of x.sources){
  if(!exact(s,['kind','sourceId','revision','coverage'])||!['CATALOG','PO','INVOICE','MANUAL'].includes(s.kind)||!id(s.sourceId)||!id(s.revision)||!['PARTIAL','COMPLETE'].includes(s.coverage))fail('INVALID_SOURCE');
 }
 for(const p of x.products){
  if(!exact(p,['productId','variantId','revision','observedAt','fields'])||!pair(p)||!id(p.revision)||!text(p.observedAt,40)||!Number.isFinite(Date.parse(p.observedAt))||!plain(p.fields)||Object.keys(p.fields).some(k=>!allowedFields.has(k)&&!['brandName','categoryName','supplierName','onHand','supplierLinks'].includes(k))||!safeValue(p.fields)||products.has(key(p)))fail('INVALID_PRODUCT');
  products.set(key(p),p);
 }
 for(const c of x.changes){
  const p=products.get(key(c)),k=JSON.stringify([key(c),c?.field]);
  if(!exact(c,['productId','variantId','field','original','proposed'])||!p||!allowedFields.has(c.field)||!Object.hasOwn(p.fields,c.field)||JSON.stringify(p.fields[c.field])!==JSON.stringify(c.original)||!safeValue(c.proposed)||JSON.stringify(c.original)===JSON.stringify(c.proposed)||changes.has(k))fail('INVALID_CHANGE');
  changes.add(k);
 }
 for(const t of x.selection){if(!exact(t,['productId','variantId'])||!products.has(key(t))||selected.has(key(t)))fail('INVALID_SELECTION');selected.add(key(t))}
 for(const l of x.invoiceLines){if(!exact(l,['draftId','lineId','revision','poId'])||!id(l.draftId)||!id(l.lineId)||!id(l.revision)||!(l.poId===null||id(l.poId))||lines.has(JSON.stringify([l.draftId,l.lineId])))fail('INVALID_INVOICE_REFERENCE');lines.add(JSON.stringify([l.draftId,l.lineId]))}
 const encoded=JSON.stringify(x);if(encoded.length>8*1024*1024)fail('WORKSPACE_TOO_LARGE');return JSON.parse(encoded);
}
export function createWorkspaceRepository({pool,authorize,admitSnapshot}={}){
 if(typeof pool?.connect!=='function'||typeof authorize!=='function'||typeof admitSnapshot!=='function')fail('WORKSPACE_HOST_REQUIRED');
 // authorize is trusted request-local current authority; admitSnapshot independently
 // validates source/field provenance and invoice links. Shape validation is not authority.
 async function authority(context,operation){const a=await authorize(context,operation);if(!id(a?.employeeId)||!id(a.scopeId)||typeof a.assertCurrent!=='function')fail('WORKSPACE_DENIED');await a.assertCurrent();return a}
 async function tx(fn){const c=await pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r}catch(e){try{await c.query('ROLLBACK')}catch{}throw e}finally{c.release()}}
 const scoped=(a,p)=>[p,a.employeeId,a.scopeId];
 async function lock(c,a,p){const r=await c.query('SELECT project_id,title,version,state,updated_at FROM hc_edit_workspace.projects WHERE project_id=$1 AND employee_id=$2 AND scope_id=$3 FOR UPDATE',scoped(a,p));if(r.rowCount!==1)fail('PROJECT_UNAVAILABLE');return r.rows[0]}
 return Object.freeze({
 async create(context,{projectId,title}){const a=await authority(context,'create');if(!id(projectId)||!text(title,160)||!title.trim())fail('INVALID_PROJECT');return tx(async c=>{await a.assertCurrent();const r=await c.query('INSERT INTO hc_edit_workspace.projects(project_id,employee_id,scope_id,title) VALUES($1,$2,$3,$4) RETURNING project_id,title,version,state,updated_at',[...scoped(a,projectId),title.trim()]);await a.assertCurrent();return r.rows[0]})},
 async list(context){const a=await authority(context,'read');return tx(async c=>{const r=await c.query("SELECT project_id,title,version,state,updated_at FROM hc_edit_workspace.projects WHERE employee_id=$1 AND scope_id=$2 AND state NOT IN ('complete','discarded') ORDER BY updated_at DESC LIMIT 100",[a.employeeId,a.scopeId]);await a.assertCurrent();return r.rows})},
 async load(context,projectId){const a=await authority(context,'read');if(!id(projectId))fail('INVALID_PROJECT');return tx(async c=>{const p=await lock(c,a,projectId);if(['complete','discarded'].includes(p.state))fail('PROJECT_UNAVAILABLE');const r=await c.query('SELECT version,payload,created_at FROM hc_edit_workspace.snapshots WHERE project_id=$1 ORDER BY version DESC LIMIT 1',[projectId]);await a.assertCurrent();return {project:p,snapshot:r.rows[0]??null}})},
 async checkpoint(context,{projectId,expectedVersion,requestId,snapshot}){const a=await authority(context,'checkpoint');if(!id(projectId)||!id(requestId)||!Number.isSafeInteger(expectedVersion)||expectedVersion<1)fail('INVALID_CHECKPOINT');const payload=validateWorkspaceSnapshot(snapshot);await admitSnapshot(a,payload);return tx(async c=>{const p=await lock(c,a,projectId);if(p.state!=='draft')fail('PROJECT_NOT_EDITABLE');const prior=await c.query('SELECT version,payload=$3::jsonb AS same FROM hc_edit_workspace.snapshots WHERE project_id=$1 AND request_id=$2',[projectId,requestId,JSON.stringify(payload)]);if(prior.rowCount){if(!prior.rows[0].same)fail('REQUEST_CONFLICT');await a.assertCurrent();return {version:prior.rows[0].version,replayed:true}}if(String(p.version)!==String(expectedVersion))fail('PROJECT_VERSION_CONFLICT');await a.assertCurrent();const r=await c.query('UPDATE hc_edit_workspace.projects SET version=version+1,updated_at=now() WHERE project_id=$1 AND employee_id=$2 AND scope_id=$3 RETURNING version,updated_at',scoped(a,projectId));const v=r.rows[0].version;await c.query('INSERT INTO hc_edit_workspace.snapshots(project_id,version,request_id,payload) VALUES($1,$2,$3,$4::jsonb)',[projectId,v,requestId,JSON.stringify(payload)]);await a.assertCurrent();return {version:v,updatedAt:r.rows[0].updated_at,replayed:false}})}
 });
}
