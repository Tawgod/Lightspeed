// Separate, uncommissioned multi-tool fixture acceptance candidate.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createPortalServer} from './portal.mjs';
import {reviewedSettingsMount} from './settings-entry.mjs';
import {buildStandalone} from './fixtures/product-manager/build-standalone.mjs';
const spec=Object.freeze([
 {routeId:'products',owner:'Product Manager',sourceRevision:'cf3d9f164c793d7f4fb9f96883813008468a3c42',bytes:89902,sha256:'c60bb3fb6027da872fbaaf89f03291906b0248a79f51f8cd5e335f436b57eb8e',script:'GlY+zXdBNMkj3OzCKkD+XPSC++UYhGT3BjtZwtyqdKA='},
 {routeId:'orders',owner:'Unified Orders',sourceRevision:'f007f44c90b07c084d5f71d3bbeaa82941962cf0',bytes:50980,sha256:'b2c4edc857c90afc56558ef94428abe816958e969413e7c6c5bb0d89a829c44f',script:'Grj3gTFMLkOvLJvis5DzThZKLZbyvvsLF9yMCZxOEV8=',file:'unified-orders-web-orders.html'},
 {routeId:'receiving',owner:'Unified Orders',sourceRevision:'f007f44c90b07c084d5f71d3bbeaa82941962cf0',bytes:13673,sha256:'c294a6900dca5b23f32856efb64f4ac665d47858b3579e547bb4ea5b96f96d76',script:'K+xcZCfxp5vQ5JIKLpavDW6V0NQ7jgr9BoPXc+2ymIo=',file:'unified-orders-web-receiving.html'}
]);
export function reviewedToolMounts(){
 return spec.map(s=>{
 const html=s.file?readFileSync(new URL('./fixtures/unified-orders/'+s.file,import.meta.url),'utf8'):buildStandalone().html;
 const sha256=createHash('sha256').update(html).digest('hex');
 const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>createHash('sha256').update(m[1]).digest('base64'));
 if(Buffer.byteLength(html)!==s.bytes||sha256!==s.sha256||scripts.length!==1||scripts[0]!==s.script)throw Error('Owner artifact pin mismatch: '+s.routeId);
 return {routeId:s.routeId,owner:s.owner,sourceRevision:s.sourceRevision,mode:'fictional-only',html,sha256,scriptHashes:scripts};
 });
}
export function createToolPreview(config){
 if(config.fixtureOnly!==true)throw Error('Fictional preview required');
 return createPortalServer({...config,interactiveMounts:[reviewedSettingsMount(),...reviewedToolMounts()]});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 createToolPreview({publicOrigin:process.env.HC_PUBLIC_ORIGIN,basePath:process.env.HC_PUBLIC_BASE_PATH??'',fixtureOnly:process.env.HC_WEB_FIXTURE_ONLY==='1'}).listen(Number(process.env.PORT??8080),process.env.HOST??'127.0.0.1');
}
