// Native and real browser test of the isolated owner PIN-only fixture. No vendor,
// real identity, public ingress, deployment or production data.
import test from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'node:https';import {createServer as reserve} from 'node:net';
import {execFileSync,spawn} from 'node:child_process';import {mkdtempSync,readFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createAlphaPrivateBindings,createAlphaPrivateHost} from '../.core-source/services/lightspeed/alphaPrivateHost.mjs';
import {startHcPinOnlyToolDevelopment} from '../.security-source/tests/fixtures/hcPinOnlyToolDevelopment.mjs';
import {startDevelopmentPinFixture} from '../.timeclock-source/timeclock/management/development-pin-fixture.mjs';
import {createPinOnlyPresentation} from './pin-only-presentation.mjs';
const deployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
const policy=(revision,tools)=>({revision,tools,operations:tools.length?['catalog.product.read']:[],policy:{toolPolicies:Object.fromEntries(tools.map(tool=>[tool,{operations:['catalog.product.read'],policy:{fields:['name']}}]))}});
test('common login/dashboard with ordinary, manager and restricted policy and no provider',async t=>{
 const temp=reserve();await new Promise(r=>temp.listen(0,'127.0.0.1',r));const port=temp.address().port;await new Promise(r=>temp.close(r));
 const origin='https://127.0.0.1:'+port,basePath='/HobbyCorner';
 const bindings=createAlphaPrivateBindings({origin,basePath,tenant:'hc-development-fixture',audience:'hc-dev-fixture',admitHost:()=>({site:'store',device:'fixture-pc',generation:'g1'})});
 const app=await startHcPinOnlyToolDevelopment({enabled:true,environment:'test',deployment,bindings,startIdentityFixture:startDevelopmentPinFixture,assignedPolicies:{'91001':policy('ordinary',['products']),'91002':policy('manager',['products','scanner','count']),'91003':policy('restricted',[])},admitLogin:()=>true,createAlphaPrivateHost,...createPinOnlyPresentation()});
 const dir=mkdtempSync(join(tmpdir(),'hc-pin-only-'));let server;
 t.after(async()=>{if(server?.listening)await new Promise(r=>server.close(r));await app.close();rmSync(dir,{recursive:true,force:true})});
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',join(dir,'key'),'-out',join(dir,'cert')],{stdio:'ignore'});
 server=createServer({key:readFileSync(join(dir,'key')),cert:readFileSync(join(dir,'cert'))},app.handler);await new Promise(r=>server.listen(port,'127.0.0.1',r));
 await new Promise((resolve,reject)=>{const child=spawn(process.env.HC_HOSTED_PYTHON||'python3',['shared-web/pin-only-web-browser.py'],{stdio:['pipe','pipe','pipe']});let output='';const timer=setTimeout(()=>{child.kill();reject(Error('PIN browser timeout'))},60000);child.stdout.on('data',v=>output+=v.toString());child.stderr.resume();child.on('error',e=>{clearTimeout(timer);reject(e)});child.on('close',code=>{clearTimeout(timer);if(code===0&&output.includes('PASS_PIN_ONLY')){t.diagnostic(output.trim());resolve()}else reject(Error('PIN browser failed: '+output.trim()))});child.stdin.end(JSON.stringify({origin:origin+basePath,pins:Object.fromEntries(['91001','91002','91003'].map(id=>[id,app.fixturePin(id)]))}))});
 assert.equal(app.metrics().statusReads,0);
});
