import test from 'node:test';
import assert from 'node:assert/strict';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';
import {createSession,transition,consolidate,applicationManifest} from '../services/lightspeed/initialInventoryCount.js';
import {prepareOpeningStockReview as prepare,compareOpeningStockReview as compare} from '../services/lightspeed/initialInventoryOpeningReview.js';
const tenant='shop',outletId='01',sessionId='opening-count',at='2027-01-06T15:00:00.000Z';
const scope={tenant,environment:'test',location:outletId,sourceRef:'catalog',revision:'r1'};
const now=Date.parse('2027-01-06T15:01:00.000Z'),maxAgeMs=60000;
const fresh=()=>createSession({tenant,outletId,sessionId,actorId:'e1',at});
const target=i=>({productId:String(Math.floor(i/2)).padStart(6,'0'),variantId:i%2?'blue':null});
const row=i=>({entryId:'entry-'+i,identifier:String(i%1000).padStart(12,'0'),selection:null,quantity:'1',observedAt:at});
const binding=r=>hash([r.entryId,r.identifier,r.selection,scope]);
const resolution=i=>({status:'EXACT_UNIQUE',complete:true,scope,candidates:[{...target(i%1000),name:'Fictional product '+i%1000,active:true}]});
const trusted=(actorId,extra={})=>({tenant,outletId,sessionId,actorId,at,catalogScope:scope,...extra});
function add(s,i,actorId='e1',r=resolution(i)){const a=row(i),sourceId='pc-'+actorId;return transition(s,{requestId:'add-'+i,type:'add',data:{sourceId,row:a}},trusted(actorId,{sourceId,sourceKind:'scan',resolution:r,lookupBinding:binding(a)})).state;}
const freeze=s=>transition(s,{requestId:'freeze',type:'finalize',data:{confirmed:true,expectedRevision:s.revision}},trusted('e2')).state;
const stockScope={...scope,sourceRef:'inventory',revision:'inv1'};
function proof(t,quantity,stamp=now,sourceRevision='stock1'){return {active:true,countUnitVerified:true,mappingRef:'map-'+JSON.stringify(t),sourceRevision,scope:stockScope,projection:{verified:true,complete:true,revision:stockScope.revision,observedAt:new Date(stamp).toISOString(),data:{...t,outletId,quantity,unit:'each',asOf:new Date(stamp).toISOString()}}};}
test('2,001 resolved entries from two actors, exact final manifest and three-target read-only opening rehearsal',()=>{
 let s=fresh();for(let i=0;i<10;i++){const rows=Array.from({length:200},(_,j)=>row(i*200+j)),actorId=i%2?'e2':'e1',sourceId='sheet-'+i,fileDigest=hash(['file',i]);const command={requestId:'batch-'+i,type:'import',data:{sourceId,batchId:'batch-'+i,fileDigest,rows}};const t=trusted(actorId,{sourceId,sourceKind:'csv',fileDigest,resolutions:rows.map((_,j)=>resolution(i*200+j)),lookupBindings:rows.map(binding)});s=transition(s,command,t).state;if(i===0){const replay=transition(s,command,t);assert.equal(replay.replayed,true);assert.equal(replay.state.entries.length,200);}}
 s=add(s,2000,'e2');s=transition(s,{requestId:'correct-2000',type:'correct',data:{entryId:'entry-2000',expectedRevision:1,action:'quantity',quantity:'2',reason:'physical recheck'}},trusted('e2')).state;
 assert.equal(s.entries.length,2001);assert.equal(new Set(s.entries.map(e=>e.original.actorId)).size,2);assert.equal(consolidate(s).unresolved.length,0);assert.equal(consolidate(s).items.length,1000);assert.throws(()=>hash(s),/safety limits|maximum serialized size/);
 s=freeze(s);const finalized=applicationManifest(s);assert.equal(finalized.manifest.entryCount,2001);assert.equal(finalized.manifest.items.length,1000);assert.equal(s.finalization.actorId,'e2');assert.equal(s.state,'finalized');
 const selected=[target(0),target(1),target(999)],observations=selected.map(t=>proof(t,'0')),args={finalized,selected,observations,now,maxAgeMs};const artifact=prepare(args);assert.deepEqual(artifact.review.rows.map(x=>x.desired),['4','2','2']);assert.equal(artifact.review.executable,false);
 assert.equal(compare({artifact,finalized,observations,phase:'before',now,maxAgeMs}).status,'MATCH');const recordedAt=new Date(now+1000).toISOString(),later=now+2000,after=selected.map((t,i)=>proof(t,['4','2','2'][i],later,'stock2'));assert.equal(compare({artifact,finalized,observations:after,phase:'after',recordedAt,now:later,maxAgeMs}).status,'MATCH');assert.equal(compare({artifact,finalized,observations:[proof(selected[0],'3',later,'stock2'),...after.slice(1)],phase:'after',recordedAt,now:later,maxAgeMs}).status,'RECONCILE');assert.throws(()=>add(s,2001,'e1'),{code:'FINALIZED'});assert.throws(()=>prepare({...args,selected:[{productId:'uncounted',variantId:null}],observations:[proof({productId:'uncounted',variantId:null},'0')]}),{code:'COUNTED_TARGET_REQUIRED'});
});
test('actual unresolved and unfrozen count cannot supply opening manifest',()=>{let s=add(fresh(),0,'e1',null);assert.throws(()=>applicationManifest(s),{code:'FINALIZATION_REQUIRED'});assert.throws(()=>freeze(s),{code:'UNRESOLVED_OR_EMPTY'});});
test('actual finalized state tamper fails manifest revalidation before review',()=>{const s=freeze(add(fresh(),0));const bad=structuredClone(s);bad.entries[0].current.quantity='99';assert.throws(()=>applicationManifest(bad),{code:'MANIFEST_MISMATCH'});const changed=structuredClone(s);changed.finalization.manifest.items[0].counted='99';assert.throws(()=>applicationManifest(changed),{code:'MANIFEST_MISMATCH'});});
