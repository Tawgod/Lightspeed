// WEB-02: host-composed reviewed offline artifacts only. Never pass live credentials/data.
// Sandbox is defense in depth, not a guarantee against malicious authored code.
import {createHash} from 'node:crypto';
const allocated=new Set(['timeclock','attendance','inventory','products']);
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[0-9a-f]+$/.test(v);
const exact=(obj,keys)=>obj&&typeof obj==='object'&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const bounded=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n;
const digest=s=>createHash('sha256').update(s,'utf8').digest('hex');
export function validateInteractiveMounts(mounts,routes){
 if(!Array.isArray(mounts)||mounts.length>4) throw Error('Invalid interactive mounts');
 const result=Object.create(null);
 for(const m of mounts){
  if(!exact(m,['routeId','owner','sourceRevision','mode','html','sha256','scriptHashes'])) throw Error('Invalid interactive descriptor');
  const route=routes.find(r=>r.id===m.routeId);
  if(!allocated.has(m.routeId)||route?.owner!==m.owner||route.status!=='fixture'||Object.hasOwn(result,m.routeId)||m.mode!=='fictional-only') throw Error('Unallocated or duplicate interactive mount');
  if(!hex(m.sourceRevision,40)||!hex(m.sha256,64)||!bounded(m.html,1500000)||Buffer.byteLength(m.html)>1500000||digest(m.html)!==m.sha256) throw Error('Artifact revision/integrity mismatch');
  if(!Array.isArray(m.scriptHashes)||m.scriptHashes.length>8||!m.scriptHashes.every(v=>typeof v==='string'&&/^[A-Za-z0-9+/]{43}=$/.test(v))) throw Error('Invalid script hashes');
  // Inline hash-pinned scripts, no external asset bundle, no forms submission or same-origin sandbox.
  const hashes=[...new Set(m.scriptHashes)].map(v=>"'sha256-"+v+"'").join(' ')||"'none'";
  const csp="default-src 'none'; script-src "+hashes+"; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'; sandbox allow-scripts";
  result[m.routeId]=Object.freeze({html:m.html,csp,sourceRevision:m.sourceRevision,sha256:m.sha256});
 }
 return Object.freeze(result);
}
export function validateDownloadPreview(m){
 if(m===undefined||m===null)return null;
 if(!exact(m,['mode','releaseId','version','sourceRevision','sha256','sizeBytes','compatibility','instructions'])||
 m.mode!=='fictional-only'||!bounded(m.releaseId,80)||!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(m.releaseId)||
 !bounded(m.version,40)||!hex(m.sourceRevision,40)||!hex(m.sha256,64)||!Number.isSafeInteger(m.sizeBytes)||m.sizeBytes<1||
 !bounded(m.compatibility,240)||!bounded(m.instructions,1000))throw Error('Invalid fictional release metadata');
 return Object.freeze({...m});
}
