// R5 independent exact builder validation. No source mutation or external input.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createPortalServer} from './portal.mjs';
import {reviewedSettingsMount} from './settings-entry.mjs';
import {reviewedToolMounts} from './tool-preview-entry.mjs';
const revision='a1d6cf3958342cab8e241cd1f2db13cef33e7cc0';
const path='.scanner-source/extension/product-scanner/';
if(execFileSync('git',['-C','.scanner-source','rev-parse','HEAD'],{encoding:'utf8'}).trim()!==revision)throw Error('Scanner owner pin mismatch');
const build=()=>{execFileSync(process.execPath,[path+'scanner-web-build.mjs'],{stdio:'pipe'});return readFileSync(path+'scanner-web-fixture.html','utf8')};
const html=build();if(build()!==html)throw Error('Nondeterministic owner build');
const sha256=createHash('sha256').update(html).digest('hex');
const scriptHashes=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>createHash('sha256').update(m[1]).digest('base64'));
if(sha256!=='caae6bafb85340a3fbba44a119d23fc56cbcb0c117a29f51818287d326485b3f'||scriptHashes[0]!=='Ap7uc1CV3zhkU3At36PwhpJH4RFoa0FY+BW+xgQHZ+Y='||scriptHashes.length!==1||!html.includes('FICTIONAL REHEARSAL'))throw Error('Unexpected Scanner artifact');
console.log('SCANNER_ARTIFACT '+JSON.stringify({revision,bytes:Buffer.byteLength(html),sha256,scriptHashes}));
const server=createPortalServer({publicOrigin:'https://preview.invalid',basePath:process.env.HC_PUBLIC_BASE_PATH??'/HobbyCorner',fixtureOnly:true,interactiveMounts:[reviewedSettingsMount(),...reviewedToolMounts(),{routeId:'scanner',owner:'Scanner',sourceRevision:revision,mode:'fictional-only',html,sha256,scriptHashes}]});
server.listen(Number(process.env.PORT??8080),'127.0.0.1');
