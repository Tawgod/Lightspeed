// R5 exact Count owner fixture, independent of durable R4 count runtime.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createPortalServer} from './portal.mjs';
import {reviewedSettingsMount} from './settings-entry.mjs';
import {reviewedToolMounts} from './tool-preview-entry.mjs';
export function reviewedCountMount(){
 const html=readFileSync(new URL('./fixtures/inventory-counting/inventory-count-test-6-portal.html',import.meta.url),'utf8');
 const sha256=createHash('sha256').update(html).digest('hex');
 const scriptHashes=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>createHash('sha256').update(m[1]).digest('base64'));
 const bytes=Buffer.from(html,'utf8');const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 if(blob!=='434aae7f35d210d1ea7266dcbcc9a03e70167e25'||bytes.length!==68852||sha256!=='58da8e73ae89b194271c1d48c494f817fa07e3555ae3d44003c824fa0e8ece70'||scriptHashes.length!==1||scriptHashes[0]!=='pENVWqNYKEl6Oi+P2gPxQ1X6rBIhVYniIwFUh+honAY=')throw Error('Count owner artifact pin mismatch');
 console.log('COUNT_ARTIFACT '+JSON.stringify({bytes:bytes.length,sha256,scriptHashes,blob}));
 return {routeId:'inventory',owner:'Count',sourceRevision:'bb15e4222ed447a2ccf8ad84d7b898e5b515a582',mode:'fictional-only',html,sha256,scriptHashes};
}
export function createCountPreview(config){
 if(config.fixtureOnly!==true)throw Error('Fictional preview required');
 return createPortalServer({...config,interactiveMounts:[reviewedSettingsMount(),...reviewedToolMounts(),reviewedCountMount()]});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)createCountPreview({publicOrigin:process.env.HC_PUBLIC_ORIGIN,basePath:process.env.HC_PUBLIC_BASE_PATH??'',fixtureOnly:process.env.HC_WEB_FIXTURE_ONLY==='1'}).listen(Number(process.env.PORT??8080),process.env.HOST??'127.0.0.1');
