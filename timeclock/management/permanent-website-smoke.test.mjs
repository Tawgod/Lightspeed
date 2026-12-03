// Read-only public deployment acceptance. Never submit PINs or other credentials.
// Do not infer business readiness from successful public presentation.
import test from 'node:test';
import assert from 'node:assert/strict';
const origin='https://timcorp-projects.com', base='/HobbyCorner';
async function get(path,status){
 const response=await fetch(origin+path,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(10000),headers:{accept:'text/html, text/plain, text/css'}});
 assert.equal(response.status,status,path);
 assert.equal(response.headers.has('set-cookie'),false,path+' must not issue an anonymous session');
 assert.match(response.headers.get('cache-control')??'',/no-store/i);
 const text=await response.text();
 return {response,text};
}
test('permanent public Hobby Corner website and protected Timeclock boundaries',async t=>{
 await t.test('canonical dashboard, Employee Home and stylesheet',async()=>{
  const home=await get(base+'/',200),employee=await get(base+'/employee/',200);
  assert.match(home.text,/Tool Dashboard/i);assert.match(employee.text,/Employee Home/i);
  assert.match(employee.text,/Timeclock/i);
  assert.doesNotMatch(home.text+employee.text,/Fictional Employee|Fixture employee|up\.railway\.app/i);
  const css=await get(base+'/portal-assets/portal.css',200);
  assert.match(css.response.headers.get('content-type')??'',/^text\/css/i);
 });
 await t.test('uncommissioned employee and administrative paths fail closed',async()=>{
  for(const path of ['/timeclock/','/employee/schedule/','/employee/pto/','/employee/pay-history/','/admin/timeclock/','/admin/payroll/','/downloads/','/private/session','/private/session/roster','/api/timeclock/integrations/scanner/verify-pin','/api/timeclock/integrations/scanner/authorize']){
   const result=await get(base+path,503);
   assert.doesNotMatch(result.text,/pin_hash|employeeId|Fictional Employee|Fixture employee/i);
  }
 });
 await t.test('canonical slash redirect stays on same site',async()=>{
  const response=await fetch(origin+base,{redirect:'manual',signal:AbortSignal.timeout(10000)});
  assert.equal(response.status,308);
  assert.equal(new URL(response.headers.get('location'),origin).href,origin+base+'/');
  assert.equal(response.headers.has('set-cookie'),false);
 });
});
