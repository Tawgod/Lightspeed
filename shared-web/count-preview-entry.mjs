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
 if(Buffer.byteLength(html)!==68407||sha256!=='2ce8dbd34b873d438d079bd78e5388e95bb757e1212f4ffb7bf947eec4fe9e43'||scriptHashes.length!==1||scriptHashes[0]!=='fvu6BUvGb4gcPyIfPyHF8XGE4EG0KsGqW94/AOLrf8k=')throw Error('Count owner artifact pin mismatch');
 return {routeId:'inventory',owner:'Count',sourceRevision:'2e5841388c296b67ea72d95e145dfd0fa873569c',mode:'fictional-only',html,sha256,scriptHashes};
}
export function createCountPreview(config){
 if(config.fixtureOnly!==true)throw Error('Fictional preview required');
 return createPortalServer({...config,interactiveMounts:[reviewedSettingsMount(),...reviewedToolMounts(),reviewedCountMount()]});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)createCountPreview({publicOrigin:process.env.HC_PUBLIC_ORIGIN,basePath:process.env.HC_PUBLIC_BASE_PATH??'',fixtureOnly:process.env.HC_WEB_FIXTURE_ONLY==='1'}).listen(Number(process.env.PORT??8080),process.env.HOST??'127.0.0.1');
