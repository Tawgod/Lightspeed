// Recovery after confirmed transaction rollback and completed disabled variable setup.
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
function ssh(t,script,stage){return cli(['ssh','-i',process.env.HC_RAILWAY_SSH_KEY,'-p',t.p,'-e',t.e,'-s',t.s,'--','sh','-s'],{input:'set -eu\n'+checkTarget(t)+script+'\n',stage})}
function psql(input,stage){return ssh(targets.db,`export PGPASSWORD="\${POSTGRES_PASSWORD:?}"
psql -w -X -qAt -v ON_ERROR_STOP=1 -U "\${POSTGRES_USER:?}" -d hc_owner_stage_test <<'HC_SQL'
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
 const apply=process.argv.length===3&&process.argv[2]==='--apply';
 if(process.argv.length>3||(process.argv.length===3&&!apply&&process.argv[2]!=='--dry-run'))fail('INVALID_MODE');
 if(!/^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$/.test(process.env.HC_RAILWAY_SSH_KEY??''))fail('SSH_KEY_PATH_REQUIRED');
 const rl=createInterface({input:process.stdin,output:process.stdout});
 let employeeId,site,device;
 try{
  console.log(apply?'Database-only recovery: actual rollback rehearsal, then scoped commit. Existing credentials and disabled gates are preserved.':'Database-only recovery rehearsal: all database changes roll back. No Railway variable writes.');
  employeeId=(await rl.question('Existing employee numeric ID: ')).trim();
  site=(await rl.question('Authorized device site (store/home): ')).trim();
  device=(await rl.question('Stable device label: ')).trim();
  if(!eid(employeeId)||!['store','home'].includes(site)||!safe(device))fail('INVALID_OWNER_INPUT');
  if((await rl.question(apply?'Type RESUME to commit after successful rehearsal and verified backup/restore: ':'Type REHEARSE to run rollback-only: '))!==(apply?'RESUME':'REHEARSE'))fail('CANCELLED');
 }finally{rl.close()}
 const dir=mkdtempSync(join(tmpdir(),'hc-pin-recovery-'));
 const link=name=>{const t=targets[name];cli(['link','--project',t.p,'--environment',t.e,'--service',t.s],{cwd:dir,stage:'LINK_'+name.toUpperCase()});return t;};
 const read=name=>{const t=link(name);let v;try{v=JSON.parse(cli(['variable','list','--json','--service',t.s,'--environment',t.e],{cwd:dir,stage:'READ_'+name.toUpperCase()}));}catch{fail('READ_'+name.toUpperCase()+'_UNVERIFIED');}if(!v||typeof v!=='object'||Array.isArray(v))fail('VARIABLE_FORMAT_INVALID');return v;};
 try{
  const pre=psql("SELECT 'PIN_PREFLIGHT:'||CASE WHEN current_database()='hc_owner_stage_test' AND current_setting('server_version_num')::int BETWEEN 180000 AND 189999 AND to_regnamespace('hc_pin_session') IS NULL AND to_regnamespace('hc_pin_admission') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('hc_pin_session_runtime','hc_pin_admission_runtime','hc_pin_control')) THEN 'READY' ELSE 'STOP' END;",'DB_PREFLIGHT');
  if(marker(pre,'PIN_PREFLIGHT:')!=='READY')fail('DB_TARGET_NOT_EMPTY');
  console.log('DB_PREFLIGHT:READY');
  const v=Object.fromEntries(['secure','orders','web','timcorp'].map(n=>[n,read(n)]));
  for(const [n,k] of [['secure','HC_PIN_SECURE_ENABLED'],['orders','HC_PIN_ORDERS_ENABLED'],['web','HC_EMPLOYEE_PIN_ENABLED'],['timcorp','HC_EMPLOYEE_PIN_ENABLED']])if(v[n][k]!=='false')fail('GATE_NOT_DISABLED');
  for(const n of ['orders','web','timcorp'])if(v[n].HC_PIN_AUTHORITY_ORIGIN!==origin)fail('AUTHORITY_ORIGIN_MISMATCH');
  for(const n of ['secure','web'])if(v[n].HC_PIN_TENANT!==tenant||v[n].HC_PIN_AUDIENCE!==audience)fail('SCOPE_MISMATCH');
  if(Object.hasOwn(v.secure,'HC_PIN_SESSION_CATALOG_SHA256')||Object.hasOwn(v.secure,'HC_PIN_ADMISSION_CATALOG_SHA256'))fail('CATALOG_ALREADY_CONFIGURED');
  const keys=[],links=linkDefs.map(([id,tag,left,right])=>{const p='HC_PIN_'+tag;const kid=v[left][p+'_KID'];if(kid!=='v1'||v[right][p+'_KID']!==kid)fail('LINK_KID_MISMATCH');for(const field of ['REQUEST_KEY_HEX','RESPONSE_KEY_HEX']){const k=v[left][p+'_'+field];if(!/^[a-f0-9]{64}$/.test(k??'')||v[right][p+'_'+field]!==k)fail('LINK_KEY_MISMATCH');keys.push(k);}return {id,kid};});
  const gateway=v.web.HC_PIN_GATEWAY_KEY_HEX;if(!/^[a-f0-9]{64}$/.test(gateway??'')||v.timcorp.HC_PIN_GATEWAY_KEY_HEX!==gateway)fail('GATEWAY_KEY_MISMATCH');keys.push(gateway);
  const pw={};for(const r of ['session','admission']){const val=v.secure['HC_PIN_'+r.toUpperCase()+'_DATABASE_URL'];const prefix='postgresql://hc_pin_'+r+'_runtime:',suffix='@hc-secure-postgres-staging.railway.internal:5432/hc_owner_stage_test';if(typeof val!=='string'||!val.startsWith(prefix)||!val.endsWith(suffix))fail('DATABASE_URL_MISMATCH');const password=val.slice(prefix.length,-suffix.length);if(!/^[a-f0-9]{64}$/.test(password))fail('DATABASE_PASSWORD_UNAVAILABLE');pw[r]=password;keys.push(password);}
  if(new Set(keys).size!==keys.length)fail('KEY_REUSE');
  console.log('EXISTING_CONFIG:VERIFIED (all gates OFF; no credentials displayed or changed)');
 const actual=ssh(targets.orders,`node --input-type=module <<'HC_NODE'
 const id=${JSON.stringify(employeeId)},origin=new URL(process.env.SCANNER_TIMECLOCK_ORIGIN);
 if(origin.href!=='http://timeclock.railway.internal:8080/'||process.env.SCANNER_ENABLED!=='true'||String(process.env.SCANNER_SERVICE_SECRET??'').length<32)process.exit(92);
 const r=await fetch(new URL('/api/timeclock/integrations/scanner/authorize',origin),{method:'POST',headers:{'content-type':'application/json','x-scanner-service-secret':process.env.SCANNER_SERVICE_SECRET,'x-hc-employment-generation':'1'},body:JSON.stringify({employeeId:id}),redirect:'error',signal:AbortSignal.timeout(4000)});
 if(!r.ok)process.exit(93);const e=(await r.json()).employee;if(String(e?.id)!==id||e.canLookup!==true||!/^tc1-[a-f0-9]{64}$/.test(e.employmentGeneration??''))process.exit(94);console.log('PIN_GENERATION:'+e.employmentGeneration);
HC_NODE`,'ACTUAL_EMPLOYEE');
 const generation=marker(actual,'PIN_GENERATION:');if(!/^tc1-[a-f0-9]{64}$/.test(generation))fail('ACTUAL_EMPLOYEE_UNVERIFIED');
  console.log('ACTUAL_EMPLOYEE:VERIFIED');
  const token=randomBytes(32).toString('base64url'),fingerprint=h(token),devGeneration='g-'+randomBytes(16).toString('hex'),revision='pin-'+randomBytes(16).toString('hex'),expiry=Date.now()+7*86400000;
  const policy=JSON.stringify({revision,tools:[],operations:[],policy:{toolPolicies:{}}});
  if(!/COMMIT;\s*$/.test(sql))fail('MIGRATION_SOURCE_INVALID');
  const migrate=buildCommissionSql({pw,employeeId,generation,policy,revision,fingerprint,site,device,devGeneration,expiry,links});
  const ending="COMMIT;\nSELECT 'PIN_SCHEMA:COMMITTED';";
  if(!migrate.endsWith(ending))fail('MIGRATION_END_INVALID');
  async function review(out,expected){
   if(marker(out,'PIN_SCHEMA:')!==expected)fail('MIGRATION_ACK_UNKNOWN');
   const sc=JSON.parse(marker(out,'SESSION_CATALOG:')),ac=JSON.parse(marker(out,'ADMISSION_CATALOG:'));
   const sessionDigest=fingerprintHcSessionRoleCatalog(sc),admissionDigest=fingerprintHcSessionRoleCatalog(ac);
   const review={database:'hc_owner_stage_test',role:'hc_pin_session_runtime',schema:'hc_pin_session',catalogDigest:sessionDigest,tenant,lockProtocol:'hc.secure.session/1'};
   if(!await verifyHcSessionRuntimeRole({enabled:true,environment:'test',deployment:{projectId:targets.secure.p,environmentId:targets.secure.e},client:{query:async()=>({rows:[{catalog:sc}]})},review}))fail('ACTUAL_SESSION_CATALOG_REVIEW_FAILED');
   if(ac.sequenceCount!==0||!Array.isArray(ac.tables)||ac.tables.length!==3||new Set(ac.tables.map(t=>t.name)).size!==3||ac.tables.some(t=>!['devices','links','nonces'].includes(t.name)||t.kind!=='r'||t.rls!==true||t.forceRls!==true||t.owner!==false||t.select!==(t.name!=='nonces')||t.insert!==(t.name==='nonces')||t.update!==false||t.otherWrite!==false))fail('ACTUAL_ADMISSION_CATALOG_REVIEW_FAILED');
   return {HC_PIN_SESSION_CATALOG_SHA256:sessionDigest,HC_PIN_ADMISSION_CATALOG_SHA256:admissionDigest};
  }
  const rehearsal=migrate.slice(0,-ending.length)+"ROLLBACK;\nSELECT 'PIN_SCHEMA:ROLLED_BACK';";
  const digests=await review(psql(rehearsal,'DB_REHEARSAL'),'ROLLED_BACK');
  console.log('PIN_DB_REHEARSAL:PASS (transaction rolled back, restricted catalog verified)');
  if(!apply){console.log('PIN_RECOVERY_REHEARSAL=true; NO persistent database or configuration changes.');return;}
  const actualDigests=await review(psql(migrate,'DB_MIGRATION'),'COMMITTED');
  if(JSON.stringify(actualDigests)!==JSON.stringify(digests))fail('CATALOG_CHANGED_AFTER_REHEARSAL');
  console.log('PIN_DB_COMMITTED:true');
  console.log('LOCAL DEVICE CREDENTIAL — keep private, never paste into ChatGPT/GitHub: '+token);
  console.log('Device expires: '+new Date(expiry).toISOString());
  const t=link('secure');for(const [k,val] of Object.entries(digests))cli(['variable','set',k,'--stdin','--service',t.s,'--environment',t.e,'--skip-deploys'],{cwd:dir,input:val,stage:'CONFIG_'+k});
  const saved=read('secure');if(Object.entries(digests).some(([k,val])=>saved[k]!==val)||saved.HC_PIN_SECURE_ENABLED!=='false')fail('DIGEST_READBACK_FAILED');
  console.log('PIN_COMMISSION_CONFIGURED=true; all gates remain OFF. Seal scoped credentials before activation. Send only this success marker, never the transcript or token.');
 }finally{rmSync(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error('PIN_RECOVERY_STOPPED: '+String(e?.message??'UNAVAILABLE').replace(/[^A-Z0-9_]/g,'').slice(0,100));console.error('Do not rerun after a partial change. Report only the stop code. All activation flags remain OFF.');process.exitCode=1});
