// Manual reciprocal rehearsal. Place the exact reviewed Security checkout
// at .security-source, not on the legacy release branch. No real PIN/data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharedPinReservation,createSharedPinReservationClient} from '../services/sharedPinReservation.mjs';
import {createHcExistingPinIdentity} from '../.security-source/services/security/hcExistingPinIdentity.mjs';
const scope={environment:'test',tenant:'fictional',site:'store',device:'terminal-1',audience:'tools',generation:'r1'};
function fixture({reserveResult=true,withdraw=false,transportError=false}={}){
 const order=[];let current=true;
 const handle=createSharedPinReservation({reserveLogin:async x=>{order.push(['reserve',x]);if(withdraw)current=false;return reserveResult},admitRequest:async({request,body})=>{
  if(request?.boundPin!==body.pin||request?.device!==scope.device)return {status:'DENIED'};
  return {status:'ADMITTED',addressKey:'device:'+scope.tenant+':'+scope.site+':'+scope.device,checkCurrent:async()=>current,release:async()=>{}};
 }});
 const reserveLogin=createSharedPinReservationClient({checkCurrent:async()=>current,transport:async({method,path,body,addressKey})=>{
  order.push('transport');assert.equal(addressKey,'device:fictional:store:terminal-1');
  const r=await handle({method,path,body,request:{boundPin:body.pin,device:scope.device}});
  if(transportError)throw Error('uncertain acknowledgement');
  return r;
 }});
 const identity=createHcExistingPinIdentity({enabled:true,verifyCaller:async()=>current,reserveLogin,legacyIdentity:{verifyPin:async pin=>{order.push(['verify',pin]);return {id:'17',canLookup:true}},authorize:async id=>{order.push(['authorize',id]);return {id,canLookup:true}}}});
 return {identity,order};
}
test('actual Security PIN-only adapter reserves once before canonical verification and preserves leading zeros',async()=>{
 const x=fixture(),r=await x.identity.verifyPinOnly('0007',scope);
 assert.equal(r.status,'VERIFIED');assert.equal(r.employee.id,'17');
 assert.deepEqual(x.order,['transport',['reserve',{pin:'0007',ip:'device:fictional:store:terminal-1'}],['verify','0007']]);
 assert.equal((await x.identity.checkActive('17')).status,'VERIFIED');
 assert.deepEqual(x.order.at(-1),['authorize','17']);assert.equal(x.order.filter(v=>Array.isArray(v)&&v[0]==='reserve').length,1);
});
test('rate denial, unavailable result, withdrawal and lost acknowledgement do not call PIN verifier',async()=>{
 for(const [cfg,expected] of [[{reserveResult:false},'RATE_LIMITED'],[{reserveResult:undefined},'UNAVAILABLE'],[{withdraw:true},'UNAVAILABLE'],[{transportError:true},'UNAVAILABLE']]){
  // explicit nonboolean result is tested via null (undefined would take default).
  const x=fixture(cfg.reserveResult===undefined&&Object.hasOwn(cfg,'reserveResult')?{reserveResult:null}:cfg);
  assert.equal((await x.identity.verifyPinOnly('0007',scope)).status,expected);
  assert.equal(x.order.filter(v=>Array.isArray(v)&&v[0]==='verify').length,0);
  assert.equal(x.order.filter(v=>Array.isArray(v)&&v[0]==='reserve').length,1);
 }
});
test('invalid PIN or unadmitted environment never reaches transport',async()=>{
 const x=fixture();assert.equal((await x.identity.verifyPinOnly('7',scope)).status,'NOT_VERIFIED');assert.equal((await x.identity.verifyPinOnly('0007',{...scope,environment:'production'})).status,'UNAVAILABLE');assert.deepEqual(x.order,[]);
});
