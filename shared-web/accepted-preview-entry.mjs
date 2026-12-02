// Public fictional preview only. Accepted Timeclock + existing four tool mounts.
import {pathToFileURL} from 'node:url';
import {createPortalServer} from './portal.mjs';
import {reviewedSettingsMount} from './settings-entry.mjs';
import {reviewedToolMounts} from './tool-preview-entry.mjs';
import {reviewedTimeclockMounts} from './preview-entry.mjs';
import {reviewedCountMount} from './count-preview-entry.mjs';
export function createAcceptedPreview(config){
 if(config.fixtureOnly!==true)throw Error('Fictional preview required');
 return createPortalServer({...config,interactiveMounts:[reviewedSettingsMount(),...reviewedToolMounts(),...reviewedTimeclockMounts(),reviewedCountMount()]});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)createAcceptedPreview({publicOrigin:process.env.HC_PUBLIC_ORIGIN,basePath:process.env.HC_PUBLIC_BASE_PATH??'',fixtureOnly:process.env.HC_WEB_FIXTURE_ONLY==='1'}).listen(Number(process.env.PORT??8080),process.env.HOST??'127.0.0.1');
