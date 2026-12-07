// Build-time gate-OFF smoke; no Railway credentials inherited by child.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const manifest=JSON.parse(readFileSync('shared-web/pin-release-source.json'));
for(const [path,expected] of Object.entries(manifest.files)){
 const b=readFileSync(path);
 assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),expected,path);
}
const child=spawn(process.execPath,['shared-web/gateway-pin-main.mjs'],{env:{PATH:process.env.PATH,NODE_ENV:'production',PORT:'17890',RAILWAY_PROJECT_ID:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',RAILWAY_ENVIRONMENT_ID:'64f32196-52c6-4f42-a299-406e181adde8',HC_PRIVATE_PRODUCT_READ_ENABLED:'false',HC_EMPLOYEE_PIN_ENABLED:'false'},stdio:['ignore','pipe','pipe']});
let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
const get=(path,method='GET')=>fetch('http://127.0.0.1:17890'+path,{method,redirect:'manual',signal:AbortSignal.timeout(3000)});
try{
 let ready=false;for(let i=0;i<50;i++){if(child.exitCode!==null)throw Error('Child exited: '+output);try{ready=(await get('/healthz')).status===200;if(ready)break}catch{}await new Promise(r=>setTimeout(r,100))}
 assert.ok(ready,'startup: '+output);
 const rows=JSON.parse(readFileSync('shared-web/public-mount-policy.json'));
 for(const row of rows){const r=await get(row.path);assert.equal(r.status,200,row.path);assert.equal(r.headers.get('content-security-policy'),row.csp,row.path);assert.equal(r.headers.get('set-cookie'),null,row.path);assert.equal(createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'),row.sha256,row.path);assert.equal((await get(row.path,'HEAD')).status,200,row.path)}
 for(const path of ['/HobbyCorner/','/HobbyCorner/employee/','/HobbyCorner/portal-assets/portal.css'])assert.equal((await get(path)).status,200,path);
 for(const path of ['/HobbyCorner/private/session','/HobbyCorner/private/session/roster','/HobbyCorner/api/hc/v1/products/P','/HobbyCorner/tools/product-manager/api/hc/v1/products/P','/HobbyCorner/timeclock/','/HobbyCorner/admin/employees/','/HobbyCorner/downloads/chrome-addon/release.zip','/HobbyCorner/downloads/manifest.json','/HobbyCorner/tools/rewards/assets/unlisted.js'])assert.equal((await get(path)).status,503,path);
 console.log('PIN_WEB_BUILD_SMOKE_PASS '+rows.length+' exact mounts and protected denials');
}finally{if(child.exitCode===null){child.kill('SIGTERM');await once(child,'exit')}}
