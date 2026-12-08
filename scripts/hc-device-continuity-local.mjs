// Temporary, one-shot OWNER/DBA custody procedure before the Settings schema
// is installed. Not a browser enrollment route, employee permission, or
// replacement for the strong-administrator workflow. Never run the original
// commissioning migration again. No existing device is renewed in place.
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {writeFileSync,appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline/promises';

const target={p:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',e:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',s:'454f4979-6148-4ee5-9857-97bc793dc72d'};
const tenant='hobby-corner', site='store', lifetime=604800000;
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const safePlan=p=>p&&label(p.oldDevice)&&label(p.newDevice)&&p.oldDevice!==p.newDevice&&Number.isSafeInteger(p.oldExpiry)&&p.oldExpiry>0&&/^g-[a-f0-9]{32}$/.test(p.generation??'')&&/^[a-f0-9]{64}$/.test(p.fingerprint??'');
const check=p=>{if(!safePlan(p))throw Error('INVALID_REVIEWED_DEVICE_PLAN');};
const guard=`DO $$ BEGIN
 IF current_database()<>'hc_owner_stage_test'
 OR current_setting('server_version_num')::int NOT BETWEEN 180000 AND 189999
 OR to_regclass('hc_pin_admission.devices') IS NULL
 OR to_regclass('hc_pin_session.sessions') IS NULL
 OR to_regnamespace('hc_pin_admin') IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hc_pin_control'
 AND NOT rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
 AND NOT rolreplication AND NOT rolbypassrls
 AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=pg_roles.oid))
 THEN RAISE EXCEPTION 'CONTINUITY_TARGET_NOT_ELIGIBLE'; END IF;
 END $$;
 SET LOCAL ROLE hc_pin_control;
 SELECT pg_advisory_xact_lock(hashtextextended('hc.secure.session/1:hobby-corner',0::bigint));
`;
const exactOld=p=>`tenant='${tenant}' AND site='${site}' AND device='${p.oldDevice}' AND active AND not_after=${p.oldExpiry}`;
export function buildContinuityInsert(p){
 check(p);
 return `BEGIN;
 SET LOCAL lock_timeout='3s';
 SET LOCAL statement_timeout='10s';
 ${guard}
 DO $$ DECLARE t bigint:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint; BEGIN
 IF current_user<>'hc_pin_control' OR NOT EXISTS(SELECT 1 FROM hc_pin_admission.devices WHERE ${exactOld(p)} AND not_after>t)
 OR EXISTS(SELECT 1 FROM hc_pin_admission.devices WHERE tenant='${tenant}' AND site='${site}' AND device='${p.newDevice}')
 THEN RAISE EXCEPTION 'CONTINUITY_STALE_OR_ALREADY_ATTEMPTED'; END IF;
 INSERT INTO hc_pin_admission.devices(tenant,fingerprint,site,device,generation,active,not_after)
 VALUES('${tenant}','${p.fingerprint}','${site}','${p.newDevice}','${p.generation}',true,t+${lifetime});
 END $$;
 COMMIT;
 SELECT 'HC_DEVICE_CONTINUITY:COMMITTED';`;
}
export function buildContinuityReadback(p){
 check(p);
 return `BEGIN READ ONLY;
 SET LOCAL lock_timeout='3s';
 SET LOCAL statement_timeout='10s';
 ${guard}
 SELECT 'HC_DEVICE_CONTINUITY_READBACK:'||not_after::text
 FROM hc_pin_admission.devices
 WHERE tenant='${tenant}' AND site='${site}' AND device='${p.newDevice}'
 AND fingerprint='${p.fingerprint}' AND generation='${p.generation}' AND active
 AND not_after>floor(extract(epoch FROM clock_timestamp())*1000)::bigint
 AND not_after<=floor(extract(epoch FROM clock_timestamp())*1000)::bigint+${lifetime}
 AND EXISTS(SELECT 1 FROM hc_pin_admission.devices WHERE ${exactOld(p)});
 COMMIT;`;
}
function psql(sql){
 const input=`set -eu
 test "\${RAILWAY_PROJECT_ID:-}" = '${target.p}' && test "\${RAILWAY_ENVIRONMENT_ID:-}" = '${target.e}' && test "\${RAILWAY_SERVICE_ID:-}" = '${target.s}' || exit 91
 export PGPASSWORD="\${POSTGRES_PASSWORD:?}"
 psql -X -qAt -v ON_ERROR_STOP=1 -U "\${POSTGRES_USER:?}" -d hc_owner_stage_test <<'HC_SQL'
${sql}
HC_SQL
`;
 const r=spawnSync('railway',['ssh','-p',target.p,'-e',target.e,'-s',target.s,'--','sh','-s'],{input,encoding:'utf8',shell:process.platform==='win32',timeout:90000,maxBuffer:1024*1024,windowsHide:true});
 // Remote stdout/stderr must never be relayed (could contain private metadata).
 return r.error||r.status!==0?null:r.stdout;
}
const expiryIso=x=>{const n=Date.parse(x);return Number.isSafeInteger(n)&&new Date(n).toISOString()===x?n:NaN;};
const receipt=(path,value,initial=false)=>{
 const s=JSON.stringify(value)+'\n';
 if(initial)writeFileSync(path,s,{flag:'wx',mode:0o600,flush:true});
 else appendFileSync(path,s,{flush:true});
};
async function main(){
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('TRUSTED_INTERACTIVE_TERMINAL_REQUIRED');
 const rl=createInterface({input:process.stdin,output:process.stdout});let oldDevice,newDevice,oldExpiry;
 try{
  console.log('One-time owner/DBA continuity only, before Settings schema installation. Existing active device remains unchanged.');
  oldDevice=(await rl.question('Exact existing authorized STORE device nickname: ')).trim();
  oldExpiry=expiryIso((await rl.question('Exact reviewed existing expiry (ISO UTC, including milliseconds): ')).trim());
  newDevice=(await rl.question('Distinct replacement STORE device nickname: ')).trim();
  if(!label(oldDevice)||!label(newDevice)||oldDevice===newDevice||!Number.isSafeInteger(oldExpiry)||oldExpiry<=Date.now())throw Error('INVALID_REVIEWED_DEVICE_PLAN');
  if((await rl.question('Confirm you are the authorized Owner/DBA on a trusted computer and have reviewed the exact target and custody procedure. Type REENROLL STORE DEVICE: '))!=='REENROLL STORE DEVICE')throw Error('NOT_CONFIRMED');
 }finally{rl.close();}
 const token=randomBytes(32).toString('base64url');
 const p={oldDevice,newDevice,oldExpiry,generation:'g-'+randomBytes(16).toString('hex'),fingerprint:hash(token)};
 const operation=randomUUID(),path=resolve('hc-device-continuity-'+operation+'.jsonl');
 // Audit intent BEFORE any remote operation; receipt never contains token or fingerprint.
 const audit={operation,site,oldDevice,newDevice,oldExpiry:new Date(oldExpiry).toISOString(),generation:p.generation};
 receipt(path,{...audit,state:'INTENT',at:new Date().toISOString()},true);
 const result=psql(buildContinuityInsert(p));
 // A failed or lost acknowledgement must never resend the insertion.
 const readback=psql(buildContinuityReadback(p));
 const matches=(readback??'').split(/\r?\n/).map(s=>s.trim()).filter(s=>/^HC_DEVICE_CONTINUITY_READBACK:[0-9]+$/.test(s));
 const expiry=matches.length===1?Number(matches[0].split(':')[1]):NaN;
 if(!Number.isSafeInteger(expiry)||expiry<=Date.now()||expiry>Date.now()+lifetime+60000){
  receipt(path,{...audit,state:'UNKNOWN_OR_NOT_COMMITTED',at:new Date().toISOString()});
  throw Error('DEVICE_CONTINUITY_OUTCOME_UNKNOWN_DO_NOT_RERUN');
 }
 receipt(path,{...audit,state:'VERIFIED',commitAcknowledged:!!result?.split(/\r?\n/).some(s=>s.trim()==='HC_DEVICE_CONTINUITY:COMMITTED'),newExpiry:new Date(expiry).toISOString(),at:new Date().toISOString()});
 console.log('DEVICE_CONTINUITY_VERIFIED. Old device remains active until its original expiry.');
 console.log('Sanitized receipt: '+path);
 console.log('New device expires: '+new Date(expiry).toISOString());
 console.log('LOCAL DEVICE CREDENTIAL — keep private, never paste into chat/GitHub: '+token);
 console.log('Use the already reviewed canonical HTTPS Chrome cookie procedure in a separate intended browser profile, then verify existing employee PIN. Do not revoke the old device until acceptance.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{
 // Emit only allowlisted stop reason; arbitrary OS/remote errors may contain metadata.
 const reasons=['TRUSTED_INTERACTIVE_TERMINAL_REQUIRED','INVALID_REVIEWED_DEVICE_PLAN','NOT_CONFIRMED','DEVICE_CONTINUITY_OUTCOME_UNKNOWN_DO_NOT_RERUN'];
 console.error('DEVICE_CONTINUITY_STOPPED:'+ (reasons.includes(e.message)?e.message:'LOCAL_CUSTODY_OR_AUDIT_FAILED_DO_NOT_RERUN'));
 process.exitCode=1;
});
