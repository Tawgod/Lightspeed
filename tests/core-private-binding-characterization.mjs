// Reciprocal characterization of exact Core host binding, not acceptance of remote admission.
import assert from 'node:assert/strict';
import {createAlphaPrivateBindings} from '../.core-source/services/lightspeed/alphaPrivateHost.mjs';
import {createHcInstoreSession} from '../services/security/hcInstoreSession.mjs';
let current=true,admissions=0;
const bindings=createAlphaPrivateBindings({origin:'https://private.example.invalid',basePath:'/HobbyCorner',tenant:'hc-development-fixture',audience:'hc-dev-fixture',admitHost:()=>{admissions++;return current?{site:'store',device:'desk',generation:'g1'}:null;}});
const req=(path,headers={})=>({method:'GET',url:'/HobbyCorner'+path,headers:{host:'private.example.invalid',...headers}});
const login=req('/private/session/login');assert.ok(await bindings.bind(login));
const rows=new Map(),policy={revision:'p1',tools:['products'],operations:['catalog.product.read'],policy:{toolPolicies:{products:{operations:['catalog.product.read'],policy:{fields:['name']}}}}};
const session=createHcInstoreSession({enabled:true,identity:{verifyPin:()=>({status:'VERIFIED',employee:{id:'91001',active:true,employeeNumber:null}}),checkActive:()=>{throw Error('unexpected routine identity check');}},store:{insert:r=>{rows.set(r.key,structuredClone(r));return true;},get:k=>structuredClone(rows.get(k)??null),revoke:k=>{rows.get(k).revoked=true;return true;},touch:()=>false},verifyContext:bindings.verifyContext,admitLogin:()=>true,now:()=>2000000,requestMaxMs:5000,continuousSession:{readState:()=>({employeeId:'91001',status:'ACTIVE',employmentGeneration:'e1',permissionRevision:'p1'}),loadPermissions:()=>policy}});
const l=await session.login(login,{employeeId:'91001',pin:'1234'});assert.equal(l.status,'AUTHENTICATED');bindings.release(login);
const read=req('/tools/product-manager/api/hc/v1/products/P?variantId=',{cookie:'__Host-hc-alpha='+l.token,'x-tool':'scanner'});const b=await bindings.bind(read);assert.equal(b.tool,'products');assert.equal(b.api,'/api/hc/v1/products/P?variantId=');read.url=b.api;
const lease=await session.beginRequest(read,bindings.readSessionToken(read));assert.equal(lease.status,'AUTHENTICATED');assert.equal(await lease.checkCurrent(),'CURRENT');
const before=admissions;current=false;const observed=await lease.checkCurrent();assert.equal(observed,'CURRENT');assert.equal(admissions,before);assert.equal(await bindings.bind(req('/tools/product-manager/')),null);bindings.release(read);assert.equal(await lease.checkCurrent(),'NOT_VERIFIED');
console.log('Confirmed: exact Core route binding and release work; a previously bound request remains CURRENT after independent host admission is withdrawn. New requests deny. In-flight admission revalidation is missing. Characterization only; NOT acceptance.');
