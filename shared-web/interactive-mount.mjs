// WEB-02: host-composed reviewed offline artifacts only. Never pass live credentials/data.
// Sandbox is defense in depth, not a guarantee against malicious authored code.
import {createHash} from 'node:crypto';
const allocated=new Set(['timeclock','attendance','inventory','products','orders','preorders','gw-preorders','receiving','scanner','labels','ordering','rewards','split','schedule','pto','employees','payroll','settings']);
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[0-9a-f]+$/.test(v);
const exact=(obj,keys)=>obj&&typeof obj==='object'&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const bounded=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n;
const digest=s=>createHash('sha256').update(s,'utf8').digest('hex');
export function validateInteractiveMounts(mounts,routes){
 if(!Array.isArray(mounts)||mounts.length>allocated.size) throw Error('Invalid interactive mounts');
 const result=Object.create(null);
 for(const m of mounts){
  if(!exact(m,['routeId','owner','sourceRevision','mode','html','sha256','scriptHashes'])) throw Error('Invalid interactive descriptor');
  const route=routes.find(r=>r.id===m.routeId);
  if(!allocated.has(m.routeId)||route?.owner!==m.owner||!['fixture','pending'].includes(route.status)||Object.hasOwn(result,m.routeId)||m.mode!=='fictional-only') throw Error('Unallocated or duplicate interactive mount');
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

const versionParts=v=>{
 if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){1,3}$/.test(v))throw Error('Invalid Chrome version');
 const parts=v.split('.').map(Number);if(parts.some(n=>n>65535)||parts.every(n=>n===0))throw Error('Invalid Chrome version');
 while(parts.length<4)parts.push(0);return parts;
};
export function validateDownloadHistory(entries=[]){
 if(!Array.isArray(entries)||entries.length>3)throw Error('Retain at most three reviewed versions');
 const ids=new Set(), versions=new Set(), hashes=new Set();
 const rows=entries.map(e=>{
  const v=validateDownloadPreview(e);if(!v)throw Error('Missing release metadata');
  const parts=versionParts(v.version),key=parts.join('.');
  if(ids.has(v.releaseId)||versions.has(key)||hashes.has(v.sha256))throw Error('Duplicate release identity, version or digest');
  ids.add(v.releaseId);versions.add(key);hashes.add(v.sha256);
  return {...v,parts,filename:'Hobby-Corner-Chrome-Addon-v'+v.version+'.zip'};
 }).sort((a,b)=>{for(let i=0;i<4;i++)if(a.parts[i]!==b.parts[i])return b.parts[i]-a.parts[i];return 0;});
 return Object.freeze(rows.map(({parts,...v},i)=>Object.freeze({...v,slot:i===0?'latest':'previous'})));
}
