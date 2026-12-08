// Compose the existing control-plane classes with the one live owner-local
// session runtime. No schema migration, role seeding, credential management,
// alternate owner account or implicit permission grant.
import {createHcSettingsAdminAuthority} from './hcSettingsAdminAuthority.mjs';
import {createHcDeviceAdmin} from './hcDeviceAdmin.mjs';
import {createHcEnrollmentRate} from './hcEnrollmentRate.mjs';
import {createHcRoleMetadata} from './hcRoleMetadata.mjs';
import {createHcRolePolicyPublisher} from './hcRolePolicyPublisher.mjs';
import {createHcAdminBoundary} from './hcAdminBoundary.mjs';
const tenant='hobby-corner';
export function createHcOperationalAdminPorts({runtime,deployment,pool,verifyConnection,verifyBoundFactor,canAdmin,readFreshness,verifyEmployment,rolePolicy,now=Date.now,enrollmentMs}={}){
 if(typeof runtime?.verifyAdminSession!=='function'||typeof pool?.connect!=='function'||![verifyConnection,verifyBoundFactor,canAdmin,readFreshness,verifyEmployment,rolePolicy?.resolvePlan,rolePolicy?.loadOptions,now].every(f=>typeof f==='function'))throw Error('CURRENT_OWNER_CONTROL_PORTS_REQUIRED');
 const authorizeAdmin=createHcSettingsAdminAuthority({verifyEmployeeSession:ctx=>runtime.verifyAdminSession(ctx),verifyBoundFactor,canAdmin,readFreshness,now});
 const reserveEnrollmentRequest=createHcEnrollmentRate({pool,verifyConnection,now});
 const deviceAdmin=createHcDeviceAdmin({enabled:true,deployment,pool,verifyConnection,authorizeAdmin,reserveEnrollmentRequest,verifyEnrollmentIngress:async ctx=>ctx,now,...(enrollmentMs!==undefined?{enrollmentMs}:{})});
 const roleMetadata=createHcRoleMetadata({pool,verifyConnection,authorizeAdmin,resolvePlan:rolePolicy.resolvePlan,loadOptions:rolePolicy.loadOptions,now});
 const rolePublisher=createHcRolePolicyPublisher({enabled:true,deployment,pool,verifyConnection,authorizeAdmin,verifyEmployment,loadApprovedPlan:roleMetadata.loadApprovedPlan,commitRoleMetadata:roleMetadata.commitRoleMetadata,now});
 // Active and pending cookies must not create replacement requests. The
 // existing server-owned approval still controls device credential insertion.
 async function verifyEnrollmentStart({fingerprint}={}){
  if(fingerprint===null)return true;
  if(typeof fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(fingerprint))return false;
  let c;try{
   c=await pool.connect();if(await verifyConnection(c)!==true)return false;
   const who=(await c.query("SELECT current_user AS role,current_database() AS db,current_setting('server_version_num')::int AS version")).rows[0];
   if(who?.role!=='hc_pin_control'||who.db!=='hc_owner_stage_test'||who.version<180000||who.version>=190000)return false;
   const r=(await c.query("SELECT EXISTS(SELECT 1 FROM hc_pin_admission.devices WHERE tenant=$1 AND fingerprint=$2 AND active AND not_after>$3) OR EXISTS(SELECT 1 FROM hc_pin_admin.device_requests WHERE tenant=$1 AND fingerprint=$2 AND status='pending' AND expires_at>$3) AS occupied",[tenant,fingerprint,now()])).rows[0];
   return r?.occupied===false;
  }catch{return false}finally{c?.release()}
 }
 return Object.freeze({verifyEnrollmentStart,createAdminBoundary:({admit})=>createHcAdminBoundary({enabled:true,deviceAdmin,roleMetadata,rolePublisher,admit})});
}
