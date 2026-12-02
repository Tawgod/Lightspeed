import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharedSessionConsumer} from './shared-session-consumer.mjs';
const scope={environment:'isolated-test',tenant:'fixture',outlet:'store',sourceRef:'test'};
function setup(){let session={status:'ACTIVE',sessionId:'s1',actorId:'e1',scope},allowed=true,calls=0;const security={currentSession:async()=>session,authorize:async()=>allowed};const core={lookup:async()=>{calls++;return {mode:'actual-rehearsal',scope,revision:'r1',sourceRevisionVerified:true,readAuthorized:true,status:'NO_MATCH',complete:true,candidates:[]}},readSelected:async()=>{throw Error('not available')}};return {security,core,pm:createSharedSessionConsumer({security,core,scope}),deny:()=>allowed=false,expire:()=>session=null,change:()=>session={...session,sessionId:'s2'},calls:()=>calls};}
test('shared current session and authorization used for lookup',async()=>{const s=setup();assert.equal((await s.pm.lookup({kind:'exact',value:'001'})).status,'NO_MATCH');assert.equal(s.calls(),1);assert.equal(s.pm.execute,undefined)});
test('denied and expired sessions do not call Core',async()=>{const s=setup();s.deny();await assert.rejects(s.pm.lookup({kind:'exact',value:'001'}),/denied/);assert.equal(s.calls(),0);s.expire();await assert.rejects(s.pm.lookup({kind:'exact',value:'001'}),/expired/)});
test('revocation during read suppresses result',async()=>{const s=setup();const original=s.core.lookup;s.core.lookup=async q=>{const r=await original(q);s.expire();return r};await assert.rejects(s.pm.lookup({kind:'exact',value:'001'}),/expired/)});
test('session switch during read suppresses result',async()=>{const s=setup();const original=s.core.lookup;s.core.lookup=async q=>{const r=await original(q);s.change();return r};await assert.rejects(s.pm.lookup({kind:'exact',value:'001'}),/changed/)});
test('missing shared services fail closed',()=>assert.throws(()=>createSharedSessionConsumer({scope}),/unavailable/));

test('environment mismatch rejects session before Core read',async()=>{const s=setup();const original=s.security.currentSession;s.security.currentSession=async()=>({...await original(),scope:{...scope,environment:'production'}});await assert.rejects(s.pm.lookup({kind:'exact',value:'001'}),/expired/);assert.equal(s.calls(),0);});
