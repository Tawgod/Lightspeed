// Read-only post-release smoke. No PIN, protected records, writes or cookies.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const manifest=JSON.parse(readFileSync(new URL('./public-mount-policy.json',import.meta.url)));
const root='/HobbyCorner',children=['/tools/special-orders/settings/','/tools/preorders/','/tools/gw-preorders/','/tools/receiving/'];
const origins=[['upstream','https://hobby-corner-tools-web-development.up.railway.app'],['gateway','https://timcorp-gateway-git-preview-production.up.railway.app'],['canonical','https://timcorp-projects.com']];
const get=(origin,path,method='GET')=>fetch(origin+path,{method,redirect:'manual',signal:AbortSignal.timeout(12000),headers:{accept:'*/*'}});
let failures=0;
const verify=async(label,operation)=>{try{await operation();console.log('PASS '+label)}catch(e){failures++;console.log('FAIL '+label+' '+String(e.message).slice(0,180))}};
function frame(html,path){
 const nav=html.match(/<nav class="hc-global-sidebar"[\s\S]*?<\/nav>/)?.[0];assert.ok(nav,'missing shared sidebar');
 const links=[...nav.matchAll(/href="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(links.length,11);assert.equal(links.at(-1),root+'/employee/');for(const child of children)assert.ok(!links.includes(root+child));
 assert.ok(nav.includes('href="'+(children.includes(path)?root+'/tools/special-orders/':path==='/admin/payroll/'?root+'/admin/settings/':['/employee/schedule/','/employee/pto/'].includes(path)?root+'/employee/':root+path)+'" aria-current="page"'),'wrong active module');
 assert.match(html,/id="hc-nav-toggle"/);
 if(path==='/employee/'){assert.match(html,/Locked\. Re-enter the same four-digit Timeclock PIN/);assert.doesNotMatch(html,/href="\/HobbyCorner\/employee\/(?:schedule|pto|pay-history)\//)}
}
for(const [label,origin] of origins){
 if(label==='canonical'){const r=await get(origin,root+'/');if(r.status===403&&r.headers.get('cf-mitigated')==='challenge'){console.log('SKIP canonical Cloudflare challenge (not accepted)');continue}}
 for(const row of manifest)await verify(label+' '+row.path,async()=>{
  const r=await get(origin,row.path);assert.equal(r.status,200);assert.equal(r.headers.get('content-security-policy'),row.csp,'CSP mismatch');assert.equal(r.headers.get('set-cookie'),null);
  const bytes=Buffer.from(await r.arrayBuffer());assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256,'body digest drift from reviewed deployment');
  if(row.type==='text/html')frame(bytes.toString('utf8'),row.path.slice(root.length));
  assert.equal((await get(origin,row.path,'HEAD')).status,200);
 });
 for(const path of ['/','/employee/'])await verify(label+' '+root+path,async()=>{const r=await get(origin,root+path);assert.equal(r.status,200);frame(await r.text(),path)});
 for(const path of ['/employee/schedule/api/hc/v1/self','/employee/pto/api/hc/v1/self','/employee/pay-history/','/employee/api/hc/v1/me','/admin/payroll/api/hc/v1/report','/private/employee/personal/session','/private/security/owner/session','/downloads/chrome-addon/unapproved.zip'])await verify(label+' denied '+path,async()=>{const r=await get(origin,root+path);assert.ok([401,403,404,503].includes(r.status),'unexpected public access '+r.status)});
 if(label==='gateway')await verify(label+' noncanonical session denial',async()=>{const r=await get(origin,root+'/private/session');assert.equal(r.status,403,'PIN endpoints must reject noncanonical host')});
 if(label==='canonical')await verify(label+' anonymous session',async()=>{const r=await get(origin,root+'/private/session');assert.equal(r.status,401,'anonymous canonical status should be 401 when login available')});
}
if(failures){console.log('LIVE_WEBSITE_CHECK_FAILED '+failures);process.exitCode=1}else console.log('LIVE_WEBSITE_CHECK_PASS (see any skips)');
