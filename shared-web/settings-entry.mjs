// Web composition only. Owner artifact is immutable; fixture mode only.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {settingsTabbedLayout} from './settings-layout.mjs';
import {createPortalServer} from './portal.mjs';
export const settingsRevision='dfd1ae6756cb3e196fe193f7cbb9b4321be4e913';
export function originalSettingsMount(){
 const html=readFileSync(new URL('./fixtures/admin-settings/settings-fixture-v2.html',import.meta.url),'utf8');
 const sha256=createHash('sha256').update(html).digest('hex');
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>createHash('sha256').update(m[1]).digest('base64'));
 if(Buffer.byteLength(html)!==22476||sha256!=='5c92d8eee97f022c0f457ae82da0718abe69af63210504c287f89dbbf0fc3d5f'||scripts.length!==1||scripts[0]!=='vfhWxiabMpfPDYOMS/OcN0+3Usgn/Tpm6/pYKSb/GQo=')throw Error('Settings owner artifact pin mismatch');
 return Object.freeze({routeId:'settings',owner:'Admin',sourceRevision:settingsRevision,mode:'fictional-only',html,sha256,scriptHashes:Object.freeze(scripts)});
}
export function reviewedSettingsMount(){
 const owner=originalSettingsMount(),html=settingsTabbedLayout(owner.html);
 const scriptHashes=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>createHash('sha256').update(m[1]).digest('base64'));
 if(scriptHashes.length!==2||scriptHashes[0]!==owner.scriptHashes[0])throw Error('Owner script changed');
 return Object.freeze({...owner,html,sha256:createHash('sha256').update(html).digest('hex'),scriptHashes:Object.freeze(scriptHashes)});
}
export function createSettingsPreview(config){
 if(config.fixtureOnly!==true)throw Error('Fictional preview required');
 return createPortalServer({...config,interactiveMounts:[reviewedSettingsMount()]});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 createSettingsPreview({publicOrigin:process.env.HC_PUBLIC_ORIGIN,basePath:process.env.HC_PUBLIC_BASE_PATH??'',fixtureOnly:process.env.HC_WEB_FIXTURE_ONLY==='1'}).listen(Number(process.env.PORT??8080),process.env.HOST??'127.0.0.1');
}
