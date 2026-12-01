// Inventory-owned checkpoint artifact planning/verification, not a storage engine or permission issuer.
import {createHash} from 'node:crypto';
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {createInitialInventoryCheckpoint,restoreInitialInventoryCheckpoint,REDUCER} from './initialInventoryCheckpoint.js';
export const VERSION='HC-INITIAL-CHECKPOINT-PARTS/0.1';
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const need=(v,code='CHECKPOINT_PARTS')=>{if(!v)throw Object.assign(Error(code),{code});};
const positive=n=>Number.isSafeInteger(n)&&n>0;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const digest=b=>createHash('sha256').update(b).digest('hex');
// Stable byte encoding for detached, already journal-validated JSON records. No new idempotency algorithm.
const encode=v=>Buffer.from(JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x),'utf8');
function limits({partBytes,maxParts,maxBytes}){
 need(positive(partBytes)&&partBytes<=65536&&positive(maxParts)&&maxParts<=512&&positive(maxBytes)&&maxBytes<=partBytes*maxParts,'CHECKPOINT_PART_LIMIT');
}
const manifestTarget=(h,partBytes)=>({type:'inventory.initial-checkpoint-manifest',id:hash([VERSION,h.record.tenant,h.record.outletId,h.record.sessionId,h.revision,hash(h),partBytes])});
const partTarget=(manifest,index)=>({type:'inventory.initial-checkpoint-part',id:hash([VERSION,manifest.id,index])});
const row=(target,record)=>({target,revision:1,record});
// Only independently admitted committed state may be encoded. Host bounds input bytes before materialization.
export function planInitialInventoryCheckpointParts({committedHead,state,maxRecords,partBytes,maxParts,maxBytes}={}){
 limits({partBytes,maxParts,maxBytes});
 const checkpoint=createInitialInventoryCheckpoint({committedHead,state,maxRecords}),bytes=encode(checkpoint);
 need(bytes.length<=maxBytes,'CHECKPOINT_PART_LIMIT');
 const target=manifestTarget(committedHead,partBytes),parts=[],descriptors=[];
 for(let i=0;i<bytes.length;i+=partBytes){
  const chunk=bytes.subarray(i,i+partBytes),index=parts.length,t=partTarget(target,index),sha256=digest(chunk);
  need(index<maxParts,'CHECKPOINT_PART_LIMIT');
  const record={version:VERSION,manifestId:target.id,index,byteLength:chunk.length,sha256,base64:chunk.toString('base64')};
  hash(record);parts.push(row(t,record));descriptors.push({id:t.id,index,byteLength:chunk.length,sha256});
 }
 const record={version:VERSION,anchor:structuredClone(committedHead),reducer:{...REDUCER},partBytes,byteLength:bytes.length,sha256:digest(bytes),parts:descriptors};
 hash(record);return {manifest:row(target,record),parts};
}
// Readback requires exact immutable revision-1 typed rows, independent committed anchor, all parts and bounded bytes.
// Host may use this before publishing the manifest, and again when reading a committed manifest. No writes here.
export function verifyInitialInventoryCheckpointParts({manifest,parts,checkpointHead,maxRecords,partBytes,maxParts,maxBytes}={}){
 limits({partBytes,maxParts,maxBytes});
 need(exact(manifest,['target','revision','record'])&&manifest.revision===1&&exact(manifest.target,['type','id']),'CHECKPOINT_PART_MANIFEST');
 const m=manifest.record,target=manifestTarget(checkpointHead,partBytes);
 need(hash(manifest.target)===hash(target)&&exact(m,['version','anchor','reducer','partBytes','byteLength','sha256','parts'])&&m.version===VERSION&&hash(m.anchor)===hash(checkpointHead)&&hash(m.reducer)===hash(REDUCER)&&m.partBytes===partBytes&&positive(m.byteLength)&&m.byteLength<=maxBytes&&hex(m.sha256)&&Array.isArray(m.parts)&&Array.isArray(parts)&&m.parts.length===Math.ceil(m.byteLength/partBytes)&&m.parts.length===parts.length&&parts.length<=maxParts,'CHECKPOINT_PART_MANIFEST');
 hash(m);const chunks=[];let total=0;
 for(let i=0;i<parts.length;i++){
  const expected=partTarget(target,i),d=m.parts[i],r=parts[i],length=Math.min(partBytes,m.byteLength-total);
  need(exact(d,['id','index','byteLength','sha256'])&&d.id===expected.id&&d.index===i&&d.byteLength===length&&hex(d.sha256)&&exact(r,['target','revision','record'])&&r.revision===1&&hash(r.target)===hash(expected),'CHECKPOINT_PART_ORDER');
  const p=r.record;
  need(exact(p,['version','manifestId','index','byteLength','sha256','base64'])&&p.version===VERSION&&p.manifestId===target.id&&p.index===i&&p.byteLength===length&&p.sha256===d.sha256&&typeof p.base64==='string'&&p.base64.length===4*Math.ceil(length/3),'CHECKPOINT_PART_CONTENT');
  const bytes=Buffer.from(p.base64,'base64');need(bytes.length===length&&bytes.toString('base64')===p.base64&&digest(bytes)===d.sha256,'CHECKPOINT_PART_CONTENT');
  total+=bytes.length;need(total<=maxBytes,'CHECKPOINT_PART_LIMIT');chunks.push(bytes);
 }
 const bytes=Buffer.concat(chunks,total);need(total===m.byteLength&&digest(bytes)===m.sha256,'CHECKPOINT_PART_DIGEST');
 let checkpoint;try{checkpoint=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('CHECKPOINT_PART_ENCODING');}
 need(encode(checkpoint).equals(bytes),'CHECKPOINT_PART_ENCODING');
 restoreInitialInventoryCheckpoint({checkpoint,checkpointHead,currentHead:checkpointHead,events:[],maxEvents:0,maxRecords});
 return checkpoint;
}
// Caller admits committed manifest and current/historical head independently, then verifies immutable suffix.
export function restoreInitialInventoryCheckpointParts({manifest,parts,checkpointHead,currentHead,events,maxEvents,maxRecords,partBytes,maxParts,maxBytes}={}){
 const checkpoint=verifyInitialInventoryCheckpointParts({manifest,parts,checkpointHead,maxRecords,partBytes,maxParts,maxBytes});
 return restoreInitialInventoryCheckpoint({checkpoint,checkpointHead,currentHead,events,maxEvents,maxRecords});
}
