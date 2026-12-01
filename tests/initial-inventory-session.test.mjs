import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';
import {consolidate,applicationManifest} from '../services/lightspeed/initialInventoryCount.js';
import {initialSessionTarget,initialSessionKey,admitInitialSessionOriginal,planInitialInventorySession,applyInitialSessionPlan,createInitialInventorySession} from '../services/lightspeed/initialInventorySession.js';
const tenant='shop',outletId='01',sessionId='count',at='2027-01-06T15:00:00.000Z',later='2027-01-06T15:01:00.000Z';
const actor=id=>({type:'employee',realm:'employee',id,tenant,delegation:{kind:'none'}});
const catalogScope={tenant,environment:'test',location:outletId,sourceRef:'catalog',revision:'r1'};
const resolved={status:'EXACT_UNIQUE',complete:true,scope:catalogScope,candidates:[{productId:'0001',variantId:null,name:'Game',active:true}]};
const row=(entryId,identifier='000123',quantity=null)=>({entryId,identifier,selection:null,quantity,observedAt:at});
const req=(requestId,type,data)=>({sessionId,outletId,command:{requestId,type,data}});
const bind=r=>hash([r.entryId,r.identifier,r.selection,catalogScope]);
const scan=(r,sourceId='pc1')=>({catalogScope,sourceId,sourceKind:'scan',resolution:resolved,lookupBinding:bind(r)});
const add=(id,sourceId='pc1')=>req('req-'+id,'add',{sourceId,row:row(id)});
const original=(request,stored,a=actor('e1'),trusted={},stamp=later)=>({tenant,actorId:a.id,request,at:stamp,expectedRevision:stored?.revision??null,recordDigest:hash(stored?.record??null),trusted,approvalRef:'fixture-approval-'+request.command.requestId});
const plan=(o,stored,a=actor('e1'))=>planInitialInventorySession({tenant,actor:a,original:o,row:stored});
const stored=p=>({revision:p.receipt.revision,record:p.record});
const fresh=()=>stored(plan(original(req('create','create',{}),null,actor('e1'),{},at),null));
const csv=(id,sourceId,rows,fileDigest)=>req(id,'import',{sourceId,batchId:id,fileDigest,rows});
const csvTrust=r=>({catalogScope,sourceKind:'csv',sourceId:r.command.data.sourceId,fileDigest:r.command.data.fileDigest,resolutions:r.command.data.rows.map(()=>resolved),lookupBindings:r.command.data.rows.map(bind)});
const fix=(id,expectedRevision,quantity)=>req(id,'correct',{entryId:'a',expectedRevision,action:'quantity',quantity,reason:'review'});
// Disposable SQLite fixture only: exercise actual atomic storage and restart, not Core M10/Security acceptance.
function database(path){const db=new DatabaseSync(path);db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS domain(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, record TEXT NOT NULL); CREATE TABLE IF NOT EXISTS receipts(key TEXT PRIMARY KEY,digest TEXT NOT NULL,result TEXT NOT NULL); CREATE TABLE IF NOT EXISTS audit(key TEXT PRIMARY KEY,actor TEXT NOT NULL);');return db;}
const target=initialSessionTarget(tenant,outletId,sessionId);
function read(db){const r=db.prepare('SELECT revision,record FROM domain WHERE id=?').get(target.id);return r?{revision:r.revision,record:JSON.parse(r.record)}:null;}
async function commit(db,o,a=actor('e1'),{fail=false}={}){
 const key=initialSessionKey(tenant,o.request),digest=hash(o);
 db.exec('BEGIN IMMEDIATE');
 try{
  const prior=db.prepare('SELECT digest,result FROM receipts WHERE key=?').get(key);
  if(prior){assert.equal(prior.digest,digest);assert.equal(o.actorId,a.id);db.exec('COMMIT');return {replayed:true,receipt:JSON.parse(prior.result)};}
  const p=plan(o,read(db),a);
  const receipt=await applyInitialSessionPlan({insertDomain:({id,record})=>db.prepare('INSERT INTO domain VALUES (?,1,?)').run(id,JSON.stringify(record)),replaceDomain:({id,expectedRevision,record})=>assert.equal(db.prepare('UPDATE domain SET revision=revision+1,record=? WHERE id=? AND revision=?').run(JSON.stringify(record),id,expectedRevision).changes,1)},p);
  db.prepare('INSERT INTO receipts VALUES (?,?,?)').run(key,digest,JSON.stringify(receipt));db.prepare('INSERT INTO audit VALUES (?,?)').run(key,a.id);
  if(fail)throw Error('fixture rollback');db.exec('COMMIT');return {replayed:false,receipt};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
const count=(db,table)=>db.prepare('SELECT count(*) AS n FROM '+table).get().n;
test('immutable original rejects changed payload, actor and browser authority fields',()=>{const s=fresh(),r=add('a'),o=original(r,s,actor('e1'),scan(r.command.data.row));assert.throws(()=>admitInitialSessionOriginal({tenant,actor:actor('e2'),request:r,original:o}));assert.throws(()=>admitInitialSessionOriginal({tenant,actor:actor('e1'),request:add('b'),original:o}));assert.throws(()=>plan({...o,trusted:{...o.trusted,actorId:'e2'}},s));assert.throws(()=>plan({...o,recordDigest:hash(null)},s));});
test('scope isolation and monotonic audit time',()=>{let s=fresh(),r=add('a');s=stored(plan(original(r,s,actor('e1'),scan(r.command.data.row)),s));const b=add('b'),o=original(b,s,actor('e1'),scan(b.command.data.row),at);assert.throws(()=>plan(o,s),{code:'NONMONOTONIC_AUDIT'});assert.throws(()=>plan({...o,request:{...b,outletId:'02'}},s));assert.notEqual(initialSessionTarget(tenant,'02',sessionId).id,target.id);assert.notEqual(initialSessionTarget('other',outletId,sessionId).id,target.id);});
test('reordered identical same-origin import rejected, independent origins retained',()=>{let s=fresh();const a=csv('a','origin1',[row('a1','x','2.0'),row('a2','y','1')],'a'.repeat(64));s=stored(plan(original(a,s,actor('e1'),csvTrust(a)),s));const b=csv('b','origin1',[row('b1','y','1.0'),row('b2','x','2')],'b'.repeat(64));assert.throws(()=>plan(original(b,s,actor('e2'),csvTrust(b)),s,actor('e2')),{code:'DUPLICATE_IMPORT'});const c={...b,command:{...b.command,data:{...b.command.data,sourceId:'origin2'}}};s=stored(plan(original(c,s,actor('e2'),csvTrust(c)),s,actor('e2')));assert.equal(consolidate(s.record).items[0].counted,'6');assert.equal(s.record.entries[2].original.actorId,'e2');});
test('session and entry revision conflicts prevent overwrites and finalization race',()=>{let s=fresh();const a=add('a'),b=add('b','pc2'),oa=original(a,s,actor('e1'),scan(a.command.data.row)),ob=original(b,s,actor('e2'),scan(b.command.data.row,'pc2'));s=stored(plan(oa,s));assert.throws(()=>plan(ob,s,actor('e2')),{code:'SESSION_REVISION_CONFLICT'});const c=fix('fix1',1,'4'),d=fix('fix2',1,'6'),oc=original(c,s),od=original(d,s);s=stored(plan(oc,s));assert.throws(()=>plan(od,s),{code:'SESSION_REVISION_CONFLICT'});assert.throws(()=>plan(original(d,s),s),{code:'STALE_ENTRY'});const finalize=req('final','finalize',{confirmed:true,expectedRevision:s.record.revision}),of=original(finalize,s,actor('e2'),{catalogScope});s=stored(plan(of,s,actor('e2')));assert.equal(applicationManifest(s.record).manifest.items[0].counted,'4');assert.equal(s.record.finalization.actorId,'e2');assert.throws(()=>plan(original(b,s,actor('e2'),scan(b.command.data.row,'pc2')),s,actor('e2')),{code:'FINALIZED'});});
test('actual SQLite state, receipt, origin and audit survive restart; exact replay does not write',async()=>{const dir=mkdtempSync(join(tmpdir(),'hc-count-'));let db;try{const path=join(dir,'fixture.db');db=database(path);await commit(db,original(req('create','create',{}),null,actor('e1'),{},at));const a=add('a'),oa=original(a,read(db),actor('e1'),scan(a.command.data.row));await commit(db,oa);db.close();db=database(path);assert.equal(read(db).record.entries[0].original.source.sourceId,'pc1');assert.equal((await commit(db,oa)).replayed,true);assert.equal(count(db,'receipts'),2);assert.equal(count(db,'audit'),2);assert.equal(consolidate(read(db).record).items[0].counted,'1');await assert.rejects(commit(db,{...oa,actorId:'e2'},actor('e2')));const b=add('b','pc2');await commit(db,original(b,read(db),actor('e2'),scan(b.command.data.row,'pc2')),actor('e2'));assert.equal(consolidate(read(db).record).items[0].counted,'2');}finally{db?.close();rmSync(dir,{recursive:true,force:true});}});
test('actual SQLite rolls back state, receipt and audit together on fixture failure',async()=>{const db=database(':memory:');try{await commit(db,original(req('create','create',{}),null,actor('e1'),{},at));const a=add('a'),o=original(a,read(db),actor('e1'),scan(a.command.data.row));await assert.rejects(commit(db,o,actor('e1'),{fail:true}),/fixture rollback/);assert.equal(read(db).record.entries.length,0);assert.equal(count(db,'receipts'),1);assert.equal(count(db,'audit'),1);const bad=csv('bad','origin',[row('dup'),row('dup')],'a'.repeat(64));await assert.rejects(commit(db,original(bad,read(db),actor('e1'),csvTrust(bad))));assert.equal(read(db).record.entries.length,0);}finally{db.close();}});
test('separate database connections with stale admitted revision cannot overwrite',async()=>{const dir=mkdtempSync(join(tmpdir(),'hc-count-'));const path=join(dir,'fixture.db');const a=database(path),b=database(path);try{await commit(a,original(req('create','create',{}),null,actor('e1'),{},at));const x=add('x'),y=add('y','pc2'),ox=original(x,read(a),actor('e1'),scan(x.command.data.row)),oy=original(y,read(b),actor('e2'),scan(y.command.data.row,'pc2'));await commit(a,ox);await assert.rejects(commit(b,oy,actor('e2')),{code:'SESSION_REVISION_CONFLICT'});assert.equal(read(b).record.entries.length,1);assert.equal(count(b,'receipts'),2);}finally{a.close();b.close();rmSync(dir,{recursive:true,force:true});}});
test('adapter refuses missing trusted admission, authorization or fence callbacks',()=>{assert.throws(()=>createInitialInventorySession({tenant}));});
