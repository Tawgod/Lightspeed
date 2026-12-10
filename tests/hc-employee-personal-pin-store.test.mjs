import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcEmployeePersonalPinStore} from '../services/security/hcEmployeePersonalPinSession.mjs';

test('durable store persists only token and web-session digests under the fixed tenant',async()=>{
 const rows=new Map(),queries=[];
 const conn={query:async(sql,args)=>{queries.push({sql,args});if(sql.startsWith('INSERT')){rows.set(args[1],{token_digest:args[1],employee_id:args[2],web_session_digest:args[3],created_at:String(args[4]),expires_at:String(args[5]),revoked:false});return {rowCount:1,rows:[]}}if(sql.startsWith('SELECT')){const x=rows.get(args[1]);return {rowCount:x?1:0,rows:x?[x]:[]}}if(sql.startsWith('UPDATE')){const x=rows.get(args[1]);if(!x||x.revoked)return {rowCount:0,rows:[]};x.revoked=true;return {rowCount:1,rows:[]}}throw Error('unexpected query')},release(){}};
 const store=createHcEmployeePersonalPinStore({pool:{connect:async()=>conn},verifyConnection:async c=>c===conn});
 const record={key:'a'.repeat(64),employeeId:'7',webSessionDigest:'b'.repeat(64),createdAt:10,expiresAt:20,revoked:false};
 assert.equal(await store.insert(record),true);assert.deepEqual(await store.get(record.key),record);
 assert.equal(queries[0].args[0],'hobby-corner');assert.equal(queries[0].args[3],record.webSessionDigest);
 assert.equal(await store.revoke(record.key),true);assert.equal((await store.get(record.key)).revoked,true);
 assert.ok(queries.every(q=>!q.args.includes('w'.repeat(32))));
});

test('rejects unsafe rows and unverified database connections',async()=>{
 const conn={query:async()=>({rowCount:1,rows:[]}),release(){}};
 const store=createHcEmployeePersonalPinStore({pool:{connect:async()=>conn},verifyConnection:async()=>false});
 assert.equal(await store.insert({key:'x',employeeId:'7',webSessionDigest:'b'.repeat(64),createdAt:1,expiresAt:2,revoked:false}),false);
 await assert.rejects(()=>store.get('a'.repeat(64)));
});
