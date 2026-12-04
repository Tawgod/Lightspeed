// One-time actual commissioning from Owner's trusted local authenticated CLI.
// Run only from exact reviewed checkout. No PIN, no raw existing secret retrieval,
// no Bot change, no provider/employee mutation, no live gate enablement.
import {spawnSync} from 'node:child_process';
import {randomBytes,pbkdf2Sync,createHmac,createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline/promises';
import {sessionRoleCatalogSql,fingerprintHcSessionRoleCatalog,verifyHcSessionRuntimeRole} from '../services/security/hcSessionRuntimeRole.mjs';
const targets={
 secure:{p:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',e:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',s:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'},
 db:{p:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',e:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',s:'454f4979-6148-4ee5-9857-97bc793dc72d'},
 orders:{p:'f7e91de7-43f6-472e-b4ca-46b0623f8e0e',e:'c562fbb2-8431-4beb-834d-6938b3a2ad10',s:'51d921cd-70e4-47d7-9073-9dca6e83df5b'},
 web:{p:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',e:'64f32196-52c6-4f42-a299-406e181adde8',s:'944b2fe6-0966-463c-8de7-765a4191d264'},
 timcorp:{p:'b33165c4-5ada-4464-934b-75156fdc521c',e:'a8e21db6-aa74-453e-8d7d-759efc2fc728',s:'81a8514e-9f01-476b-9a8b-f19a6967a767'}
};
const origin='https://hc-secure-auth-staging-staging.up.railway.app',tenant='hobby-corner',audience='hc-tools';
const sql=readFileSync(new URL('../services/security/migrations/hc-pin-existing-secure-pg18-review.sql',import.meta.url),'utf8');
const fail=code=>{throw Error(code)};
const safe=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const eid=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const h=x=>createHash('sha256').update(x).digest('hex');
const key=()=>randomBytes(32).toString('hex');
const quote=x=>"'"+String(x).replaceAll("'","''")+"'";
function cli(args,{input,cwd,stage='RAILWAY'}={}){
 const r=spawnSync('railway',args,{cwd,input,encoding:'utf8',shell:process.platform==='win32',timeout:90000,maxBuffer:2*1024*1024,windowsHide:true});
 // Never echo remote stderr/stdout: they may contain secrets or private rows.
 if(r.error||r.status!==0)fail(stage+'_FAILED');return r.stdout;
}
const checkTarget=t=>`test "\${RAILWAY_PROJECT_ID:-}" = '${t.p}' && test "\${RAILWAY_ENVIRONMENT_ID:-}" = '${t.e}' && test "\${RAILWAY_SERVICE_ID:-}" = '${t.s}' || exit 91\n`;
function ssh(t,script,stage){return cli(['ssh','-p',t.p,'-e',t.e,'-s',t.s,'--','sh','-s'],{input:'set -eu\n'+checkTarget(t)+script+'\n',stage})}
function psql(input,stage){return ssh(targets.db,`export PGPASSWORD="\${POSTGRES_PASSWORD:?}"
psql -X -qAt -v ON_ERROR_STOP=1 -U "\${POSTGRES_USER:?}" -d hc_owner_stage_test <<'HC_SQL'
${input}
HC_SQL`,stage)}
const marker=(out,prefix)=>{const lines=out.split(/\r?\n/).map(s=>s.trim()).filter(s=>s.startsWith(prefix));if(lines.length!==1)fail('UNVERIFIED_'+prefix.replace(/[^A-Z_]/g,''));return lines[0].slice(prefix.length)};
export function scram(password){const salt=randomBytes(16),salted=pbkdf2Sync(password,salt,4096,32,'sha256'),mac=s=>createHmac('sha256',salted).update(s).digest();return 'SCRAM-SHA-256$4096:'+salt.toString('base64')+'$'+createHash('sha256').update(mac('Client Key')).digest('base64')+':'+mac('Server Key').toString('base64')}
function queryCatalog(schema){return sessionRoleCatalogSql.replaceAll('$1',quote(schema))}
export function catalogBlock(role,schema,label){
 // Read exact effective catalog as restricted session user before COMMIT.
 const q=queryCatalog(schema);
 return `SET SESSION AUTHORIZATION ${role};
 WITH c AS (${q}) SELECT CASE WHEN
 catalog->>'database'='hc_owner_stage_test' AND catalog->>'role'='${role}' AND catalog->>'loginRole'='${role}' AND catalog->>'schema'='${schema}' AND catalog->>'schemaUsage'='true'
 AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['privileged','member','databaseOwner','databaseCreate','databaseTemp','schemaOwner','schemaCreate','foreignSchemaCreate','foreignAccess','userRoutineAccess']) AS k WHERE catalog->>k IS DISTINCT FROM 'false')
 THEN 'true' ELSE 'false' END AS role_ok FROM c \\gset
 \\if :role_ok
 WITH c AS (${q}) SELECT '${label}:'||catalog::text FROM c;
 \\else
 SELECT 1/0;
 \\endif
 RESET SESSION AUTHORIZATION;
 `;
}
const linkDefs=[['hc-web-secure','WEB_SECURE','web','secure'],['hc-timcorp-web','TIMCORP_WEB','timcorp','web'],['hc-timcorp-secure','TIMCORP_SECURE','timcorp','secure'],['hc-secure-orders','SECURE_ORDERS','secure','orders'],['hc-orders-secure','ORDERS_SECURE','orders','secure']];
export function buildCommissionSql({pw,employeeId,generation,policy,revision,fingerprint,site,device,devGeneration,expiry,links}){
  return sql.replace(/COMMIT;\s*$/,'')+
   "ALTER ROLE hc_pin_session_runtime LOGIN PASSWORD "+quote(scram(pw.session))+";\n"+
   "ALTER ROLE hc_pin_admission_runtime LOGIN PASSWORD "+quote(scram(pw.admission))+";\n"+
   "SELECT pg_advisory_xact_lock(hashtextextended('hc.secure.session/1:hobby-corner',0::bigint));\n"+
   "INSERT INTO hc_pin_session.settings VALUES('hobby-corner',1,900000);\n"+
   "INSERT INTO hc_pin_session.state(tenant,employee,version,status,generation,policy) VALUES('hobby-corner',"+quote(employeeId)+",1,'ACTIVE',"+quote(generation)+","+quote(policy)+"::jsonb);\n"+
   "INSERT INTO hc_pin_session.revisions VALUES('hobby-corner',"+quote(employeeId)+",'employment',"+quote(generation)+"),('hobby-corner',"+quote(employeeId)+",'permission',"+quote(revision)+");\n"+
   "INSERT INTO hc_pin_admission.devices VALUES('hobby-corner',"+quote(fingerprint)+","+quote(site)+","+quote(device)+","+quote(devGeneration)+",true,"+expiry+");\n"+
   "INSERT INTO hc_pin_admission.links VALUES "+links.map(x=>"('hobby-corner',"+quote(x.id)+","+quote(x.kid)+",true)").join(',')+";\n"+
   catalogBlock('hc_pin_session_runtime','hc_pin_session','SESSION_CATALOG')+catalogBlock('hc_pin_admission_runtime','hc_pin_admission','ADMISSION_CATALOG')+
   "COMMIT;\nSELECT 'PIN_SCHEMA:COMMITTED';";
}
async function main(){
 if(!process.stdin.isTTY||!process.stdout.isTTY)fail('TRUSTED_INTERACTIVE_TERMINAL_REQUIRED');
 const rl=createInterface({input:process.stdin,output:process.stdout});
 let employeeId,site,device;
 try{
  console.log('Actual one-time Hobby Corner commissioning. Existing employee ID only, NEVER a PIN. Creates restricted Secure schemas/roles and scoped link credentials; all activation flags stay OFF.');
  employeeId=(await rl.question('Existing employee numeric ID for first real login: ')).trim();
  site=(await rl.question('Authorized device site (store/home): ')).trim();
  device=(await rl.question('Stable device label (letters/numbers/hyphen): ')).trim();
  if(!eid(employeeId)||!['store','home'].includes(site)||!safe(device))fail('INVALID_OWNER_INPUT');
  if(await rl.question('Type COMMISSION to apply only the new Secure scope: ')!=='COMMISSION')fail('CANCELLED');
 }finally{rl.close()}
 // Refuse a second run or any pre-existing new schema/role, before key setup.
 const pre=psql("SELECT 'PIN_PREFLIGHT:'||CASE WHEN current_database()='hc_owner_stage_test' AND current_setting('server_version_num')::int BETWEEN 180000 AND 189999 AND to_regnamespace('hc_pin_session') IS NULL AND to_regnamespace('hc_pin_admission') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('hc_pin_session_runtime','hc_pin_admission_runtime','hc_pin_control')) THEN 'READY' ELSE 'STOP' END;",'DB_PREFLIGHT');
 if(marker(pre,'PIN_PREFLIGHT:')!=='READY')fail('DB_TARGET_NOT_EMPTY');
 const actual=ssh(targets.orders,`node --input-type=module <<'HC_NODE'
 const id=${JSON.stringify(employeeId)},origin=new URL(process.env.SCANNER_TIMECLOCK_ORIGIN);
 if(origin.href!=='http://timeclock.railway.internal:8080/'||process.env.SCANNER_ENABLED!=='true'||String(process.env.SCANNER_SERVICE_SECRET??'').length<32)process.exit(92);
 const r=await fetch(new URL('/api/timeclock/integrations/scanner/authorize',origin),{method:'POST',headers:{'content-type':'application/json','x-scanner-service-secret':process.env.SCANNER_SERVICE_SECRET,'x-hc-employment-generation':'1'},body:JSON.stringify({employeeId:id}),redirect:'error',signal:AbortSignal.timeout(4000)});
 if(!r.ok)process.exit(93);const e=(await r.json()).employee;if(String(e?.id)!==id||e.canLookup!==true||!/^tc1-[a-f0-9]{64}$/.test(e.employmentGeneration??''))process.exit(94);console.log('PIN_GENERATION:'+e.employmentGeneration);
HC_NODE`,'ACTUAL_EMPLOYEE');
 const generation=marker(actual,'PIN_GENERATION:');if(!/^tc1-[a-f0-9]{64}$/.test(generation))fail('ACTUAL_EMPLOYEE_UNVERIFIED');
 const vars={secure:{HC_PIN_TENANT:tenant,HC_PIN_AUDIENCE:audience,HC_PIN_SECURE_ENABLED:'false'},orders:{HC_PIN_AUTHORITY_ORIGIN:origin,HC_PIN_ORDERS_ENABLED:'false'},web:{HC_PIN_AUTHORITY_ORIGIN:origin,HC_PIN_TENANT:tenant,HC_PIN_AUDIENCE:audience,HC_EMPLOYEE_PIN_ENABLED:'false'},timcorp:{HC_PIN_AUTHORITY_ORIGIN:origin,HC_EMPLOYEE_PIN_ENABLED:'false'}};
 const links=linkDefs.map(([id,tag,left,right])=>{const kid='v1',rq=key(),rs=key(),prefix='HC_PIN_'+tag;for(const n of [left,right])Object.assign(vars[n],{[prefix+'_KID']:kid,[prefix+'_REQUEST_KEY_HEX']:rq,[prefix+'_RESPONSE_KEY_HEX']:rs});return {id,kid}});
 const g=key();vars.web.HC_PIN_GATEWAY_KEY_HEX=g;vars.timcorp.HC_PIN_GATEWAY_KEY_HEX=g;
 const pw={session:key(),admission:key()};for(const r of ['session','admission'])vars.secure['HC_PIN_'+r.toUpperCase()+'_DATABASE_URL']='postgresql://hc_pin_'+r+'_runtime:'+pw[r]+'@hc-secure-postgres-staging.railway.internal:5432/hc_owner_stage_test';
 const token=randomBytes(32).toString('base64url'),fingerprint=h(token),devGeneration='g-'+randomBytes(16).toString('hex'),revision='pin-'+randomBytes(16).toString('hex'),expiry=Date.now()+7*86400000;
 const policy=JSON.stringify({revision,tools:[],operations:[],policy:{toolPolicies:{}}});
 // Set only the exact new scoped variables. Stdin keeps values out of command
 // line arguments and shell history. No redeploy/activation; seal in dashboard.
 const dir=mkdtempSync(join(tmpdir(),'hc-pin-custodian-'));
 function set(name,entries){
  const t=targets[name];cli(['link','--project',t.p,'--environment',t.e,'--service',t.s],{cwd:dir,stage:'LINK_'+name.toUpperCase()});
  for(const [k,v] of Object.entries(entries)){if(!/^HC_[A-Z0-9_]+$/.test(k)||typeof v!=='string'||v.includes('\n'))fail('CONFIG_INVALID');cli(['variable','set',k,'--stdin','--service',t.s,'--environment',t.e,'--skip-deploys'],{cwd:dir,input:v,stage:'CONFIG_'+name.toUpperCase()+'_'+k});}
 }
 try{
  for(const name of ['secure','orders','web','timcorp']){set(name,vars[name]);console.log('Configured disabled '+name+' references.')}
  if(!/COMMIT;\s*$/.test(sql))fail('MIGRATION_SOURCE_INVALID');
  const migrate=buildCommissionSql({pw,employeeId,generation,policy,revision,fingerprint,site,device,devGeneration,expiry,links});
  const out=psql(migrate,'DB_MIGRATION');if(marker(out,'PIN_SCHEMA:')!=='COMMITTED')fail('MIGRATION_ACK_UNKNOWN');
  const sc=JSON.parse(marker(out,'SESSION_CATALOG:')),ac=JSON.parse(marker(out,'ADMISSION_CATALOG:'));
  const sessionDigest=fingerprintHcSessionRoleCatalog(sc),admissionDigest=fingerprintHcSessionRoleCatalog(ac);
  const review={database:'hc_owner_stage_test',role:'hc_pin_session_runtime',schema:'hc_pin_session',catalogDigest:sessionDigest,tenant,lockProtocol:'hc.secure.session/1'};
  if(!await verifyHcSessionRuntimeRole({enabled:true,environment:'test',deployment:{projectId:targets.secure.p,environmentId:targets.secure.e},client:{query:async()=>({rows:[{catalog:sc}]})},review}))fail('ACTUAL_SESSION_CATALOG_REVIEW_FAILED');
  if(!Array.isArray(ac.tables)||ac.tables.length!==3||ac.tables.some(t=>!['devices','links','nonces'].includes(t.name)||t.rls!==true||t.forceRls!==true||t.owner!==false||t.select!==(t.name!=='nonces')||t.insert!==(t.name==='nonces')||t.update!==false||t.otherWrite!==false))fail('ACTUAL_ADMISSION_CATALOG_REVIEW_FAILED');
  set('secure',{HC_PIN_SESSION_CATALOG_SHA256:sessionDigest,HC_PIN_ADMISSION_CATALOG_SHA256:admissionDigest});
  console.log('PIN_COMMISSION_CONFIGURED=true; actual employee eligibility and explicit empty permissions recorded; all gates remain OFF.');
  console.log('LOCAL DEVICE CREDENTIAL — keep private, never paste into ChatGPT/GitHub: '+token);
  console.log('Device expires: '+new Date(expiry).toISOString());
  console.log('Seal newly configured *_KEY_HEX and *_DATABASE_URL variables in the exact Railway services before activation. Send only PIN_COMMISSION_CONFIGURED=true, not this terminal transcript.');
 }finally{rmSync(dir,{recursive:true,force:true})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('PIN_COMMISSION_STOPPED: '+String(e?.message??'UNAVAILABLE').replace(/[^A-Z0-9_]/g,'').slice(0,100));console.error('Do not rerun after a partial change. Report only the stop code. All activation flags are intended to remain OFF.');process.exitCode=1});
