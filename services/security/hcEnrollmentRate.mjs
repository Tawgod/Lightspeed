// Separate enrollment request budget; does not replace or weaken the existing
// PIN login limiter. Only the reviewed control-plane connection may use it.
import {createHash} from 'node:crypto';
const tenant='hobby-corner';
export function createHcEnrollmentRate({pool,verifyConnection,now=Date.now}={}){
 if(typeof pool?.connect!=='function'||typeof verifyConnection!=='function'||typeof now!=='function')throw Error('REVIEWED_CONTROL_REQUIRED');
 return async function reserve(bucket){
  if(typeof bucket!=='string'||!bucket||bucket.length>512)return false;
  let c,begun=false,bad=false;
  try{
   c=await pool.connect();if(await verifyConnection(c)!==true)throw Error();
   const r=(await c.query("SELECT current_user AS role,current_database() AS db,current_setting('server_version_num')::int AS version")).rows[0];
   if(r?.role!=='hc_pin_control'||r.db!=='hc_owner_stage_test'||r.version<180000||r.version>=190000)throw Error();
   await c.query('BEGIN');begun=true;
   await c.query("SELECT pg_advisory_xact_lock(hashtextextended('hc.enrollment.rate/1:hobby-corner',0::bigint))");
   const t=now();if(!Number.isSafeInteger(t)||t<0)throw Error();
   const w=Math.floor(t/60000)*60000,b=createHash('sha256').update(bucket).digest('hex');
   await c.query("DELETE FROM hc_pin_admin.enrollment_rate WHERE tenant=$1 AND window_start<$2",[tenant,w]);
   const count=async k=>(await c.query("SELECT attempts FROM hc_pin_admin.enrollment_rate WHERE tenant=$1 AND bucket=$2 AND window_start=$3",[tenant,k,w])).rows[0]?.attempts??0;
   if(await count('global')>=60||await count(b)>=6){await c.query('COMMIT');begun=false;return false}
   for(const k of ['global',b])await c.query("INSERT INTO hc_pin_admin.enrollment_rate VALUES($1,$2,$3,1) ON CONFLICT(tenant,bucket,window_start) DO UPDATE SET attempts=hc_pin_admin.enrollment_rate.attempts+1",[tenant,k,w]);
   await c.query('COMMIT');begun=false;return true
  }catch{bad=true;if(begun)await c?.query('ROLLBACK').catch(()=>{});return false}finally{c?.release(bad?Error('CONTROL_CONNECTION_UNAVAILABLE'):undefined)}
 }
}
