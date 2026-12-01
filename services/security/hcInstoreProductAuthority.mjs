// Isolated product.read consumer of the canonical shared session. No route or live grants.
import {randomBytes} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
const operation='catalog.product.read';
const coreKeys=['tenant','environment','location','sourceRef','revision'];
const contextKeys=['tenant','environment','site','device','audience','generation'];
const literal=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const employee=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const known=(x,keys)=>plain(x)&&Object.keys(x).every(k=>keys.includes(k));
const unique=(x,valid)=>Array.isArray(x)&&x.length<=500&&x.every(valid)&&new Set(x).size===x.length;
const fields=['productId','variantId','name','sku','description','retail','wholesale','categoryId','brandId','tagIds','supplierLinks','supplierLinks.supplierId','supplierLinks.supplierCode','supplierLinks.cost','identifiers','identifiers.kind','identifiers.value'];
const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','ALIAS','CUSTOM','ITF','JAN'];
const moneyKeys=['amount','currency','basis'];
const money=x=>x===null||exact(x,moneyKeys)&&typeof x.amount==='string'&&/^(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x.amount)&&typeof x.currency==='string'&&/^[A-Z]{3}$/.test(x.currency)&&typeof x.basis==='string'&&x.basis.length>0&&x.basis.length<=256;
const text=x=>x===null||typeof x==='string'&&x.length<=16384&&!x.includes('\0');
const target=x=>exact(x,['id','variantId'])&&id(x.id)&&(x.variantId===null||id(x.variantId));
const scope=x=>exact(x,coreKeys)&&coreKeys.every(k=>literal(x[k]))&&x.environment==='test';
const context=x=>exact(x,contextKeys)&&contextKeys.every(k=>literal(x[k]))&&x.environment==='test';
function permits(data,t,g){
 if(!known(data,fields.filter(k=>!k.includes('.')))||data.productId!==t.id||!Object.hasOwn(data,'variantId')||data.variantId!==t.variantId)return false;
 const allowed=new Set(g.fields);if(!Object.keys(data).every(k=>allowed.has(k)))return false;
 for(const k of ['name','sku','description'])if(Object.hasOwn(data,k)&&!text(data[k]))return false;
 for(const k of ['categoryId','brandId'])if(Object.hasOwn(data,k)&&data[k]!==null&&!id(data[k]))return false;
 for(const k of ['retail','wholesale'])if(Object.hasOwn(data,k)&&!money(data[k]))return false;
 if(Object.hasOwn(data,'tagIds')&&!unique(data.tagIds,id))return false;
 if(Object.hasOwn(data,'supplierLinks')){
  if(!Array.isArray(data.supplierLinks)||data.supplierLinks.length>500)return false;
  const seen=new Set();for(const l of data.supplierLinks){
   if(!known(l,['supplierId','supplierCode','cost'])||!id(l.supplierId)||seen.has(l.supplierId)||!g.supplierIds.includes(l.supplierId)||!Object.keys(l).every(k=>allowed.has('supplierLinks.'+k))||Object.hasOwn(l,'supplierCode')&&!text(l.supplierCode)||Object.hasOwn(l,'cost')&&!money(l.cost))return false;
   seen.add(l.supplierId);
  }
 }
 if(Object.hasOwn(data,'identifiers')){
  if(!Array.isArray(data.identifiers)||data.identifiers.length>500)return false;
  const seen=new Set();for(const i of data.identifiers){
   if(!exact(i,['kind','value'])||!allowed.has('identifiers.kind')||!allowed.has('identifiers.value')||!g.identifierKinds.includes(i.kind)||typeof i.value!=='string'||!i.value.length||i.value.length>256)return false;
   const k=JSON.stringify([i.kind,i.value]);if(seen.has(k))return false;seen.add(k);
  }
 }
 return true;
}
// readScope and readGrant are trusted server-only adapters. They must independently
// read current admitted source and policy, not echo client input or cached grants.
// bindRequest is one-shot, per incoming request; discard it after response.
export function createHcInstoreProductAuthority({enabled=false,session,readScope,readGrant}={}){
 const ready=enabled===true&&typeof session?.verify==='function'&&typeof readScope==='function'&&typeof readGrant==='function';
 return Object.freeze({bindRequest(req,token){
  let initial,stage='new',failure=null,approved=null;
  const binding=randomBytes(32).toString('base64url');
  const fail=(status='DENIED')=>{failure??=status;stage='failed';return null;};
  const matches=a=>exact(a,['binding','scope'])&&a.binding===binding&&equal(a.scope,initial?.scope);
  async function current(t){
   if(!ready)return fail('UNAVAILABLE');
   const s=await session.verify(req,token);
   if(s?.status==='UNAVAILABLE')return fail('UNAVAILABLE');
   if(s?.status!=='AUTHENTICATED')return fail('SESSION_REQUIRED');
   if(!employee(s.employee?.id)||s.employee.active!==true||!context(s.scope))return fail();
   const ctx=structuredClone(s.scope),actor=s.employee.id;
   const mapped=structuredClone(await readScope({employeeId:actor,context:structuredClone(ctx)}));
   if(mapped===null||mapped===undefined)return fail('UNAVAILABLE');
   if(!exact(mapped,['site','scope'])||mapped.site!==ctx.site||!scope(mapped.scope)||mapped.scope.tenant!==ctx.tenant)return fail();
   const query={employeeId:actor,context:ctx,scope:mapped.scope,operation,target:structuredClone(t)};
   const g=structuredClone(await readGrant(structuredClone(query)));
   if(g===null||g===undefined)return fail('UNAVAILABLE');
   if(!exact(g,['employeeId','context','scope','operation','target','revision','allowed','restricted','fields','supplierIds','identifierKinds'])||!Object.keys(query).every(k=>equal(g[k],query[k]))||!literal(g.revision)||g.allowed!==true||g.restricted!==false||!unique(g.fields,k=>fields.includes(k))||!['productId','variantId'].every(k=>g.fields.includes(k))||!unique(g.supplierIds,id)||!unique(g.identifierKinds,k=>kinds.includes(k)))return fail();
   if(initial&&!equal(initial,g))return fail();
   initial=g;return g;
  }
  const result=()=>({binding,scope:structuredClone(initial.scope)});
  async function authorize(request,q){
   try{
    if(failure||request!==req||q?.operation!=='product.read'||!target(q.input))return fail();
    const phase=q.phase,t=structuredClone(q.input);
    if(phase==='before'){
     if(stage!=='new'||q.previous!==null)return fail();
    }else if(!matches(q.previous)||!equal(t,initial.target))return fail();
    if(phase==='provider'&&!['before','provider'].includes(stage)||phase==='beforeAdmission'&&stage!=='provider'||phase==='disclose'&&stage!=='projected'||!['before','provider','beforeAdmission','disclose'].includes(phase))return fail();
    const g=await current(t);if(!g)return null;
    if(phase==='disclose'){
     const p=q.projection;if(!exact(p,['revision','complete','observedAt','data'])||!equal(p,approved)||!permits(p.data,t,g))return fail();
    }
    stage=phase;return result();
   }catch{return fail('UNAVAILABLE');}
  }
  async function authorizeProjection(q){
   try{
    if(failure||stage!=='beforeAdmission'||q?.operation!=='product.read'||!equal(q.input,initial.target)||!matches(q.authority)||q.verified!==true||q.revision!==initial.scope.revision||typeof q.complete!=='boolean'||typeof q.observedAt!=='string'||new Date(q.observedAt).toISOString()!==q.observedAt){fail();return false;}
    const p=structuredClone({revision:q.revision,complete:q.complete,observedAt:q.observedAt,data:q.data});
    const g=await current(initial.target);if(!g)return false;
    if(!permits(p.data,initial.target,g)){fail();return false;}
    approved=p;stage='projected';return true;
   }catch{fail('UNAVAILABLE');return false;}
  }
  return Object.freeze({authorize,authorizeProjection,getFailure:()=>failure});
 }});
}
