import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcLaunchOwnerBrowser} from '../services/security/hcLaunchOwnerBrowser.mjs';
const token=Buffer.alloc(32,3).toString('base64url'),base='/HobbyCorner/private/security/',cookie='__Secure-hc-owner='+token;
function fixture(){
 let authorized=false,calls=[];
 const owner={async login(p){calls.push('login');if(p!=='fixture-password-long')return {status:'NOT_VERIFIED'};authorized=true;return {status:'AUTHENTICATED',token,expiresAt:10000}},async authorize(t){return authorized&&t===token?{employeeId:'Owner',method:'owner-password',expiresAt:10000}:null},async logout(t){if(t!==token)return {status:'NOT_VERIFIED'};authorized=false;return {status:'LOGGED_OUT'}}};
 const browser=createHcLaunchOwnerBrowser({verifyIngress:async c=>c.trusted===true,control:{owner,async roles(route,method,t,input){calls.push([route,method,input]);return {status:'OK',revision:'fixture'}}}});
 const request=(route,method='GET',body='',rawCookie='',extra={})=>browser({trusted:true,path:base+route,query:'',method,body,cookie:rawCookie,requestOrigin:'https://timcorp-projects.com',contentType:'application/json',...extra});
 return {request,calls};
}
test('Owner login uses separate cookie and never exposes password or token in JSON',async()=>{
 const {request}=fixture();
 const r=await request('owner/login','POST',JSON.stringify({password:'fixture-password-long'}));
 assert.equal(r.status,200);assert.deepEqual(JSON.parse(r.body),{status:'AUTHENTICATED',owner:'Owner',expiresAt:10000});
 assert.equal(r.cookie,cookie+'; Path='+base+'; Secure; HttpOnly; SameSite=Strict');
 assert.equal((await request('roles','GET','',cookie)).status,200);
 assert.equal((await request('owner/session','GET','',cookie)).status,200);
 const l=await request('owner/logout','POST','{}',cookie);
 assert.equal(l.status,200);assert.match(l.cookie,/Max-Age=0/);
 assert.equal((await request('roles','GET','',cookie)).status,401);
});
test('untrusted ingress, employee session, CSRF, extra fields and unknown routes deny',async()=>{
 const {request,calls}=fixture();
 assert.equal((await request('owner/login','POST','{"password":"fixture-password-long"}','',{trusted:false})).status,403);
 assert.equal((await request('owner/login','POST','{"password":"fixture-password-long"}','',{requestOrigin:'https://other.example'})).status,403);
 assert.equal((await request('owner/login','POST','{"password":"fixture-password-long","employeeId":"42"}')).status,400);
 assert.equal((await request('roles','GET','','__Secure-hc-session='+token)).status,400);
 assert.equal((await request('device/confirm','POST','{}')).status,404);
 assert.equal((await request('roles','GET','','',{query:'?employeeId=42'})).status,400);
 assert.equal(calls.length,0);
});
