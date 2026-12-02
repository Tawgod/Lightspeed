// Builds the separate opaque-frame fictional candidate from the exact standalone artifact.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const strip=s=>s.replace(/^import .*;\\r?\\n/gm,'').replace(/^export /gm,'');
const original=read('inventory-count-test-6.html'),ui=strip(read('ui.mjs')),portalUI=strip(read('portal-ui.mjs'));
if(!original.includes(ui))throw Error('Standalone artifact does not match UI');
const html=original.replace(ui,portalUI).replace("Test 6: pinned shared Catalog and Inventory /0.2 functions, running locally. No live API, provider coverage, shared database or stock application. Starts a fresh test session; previous test data is not imported.","Test 6 portal: fictional sample only. Refresh discards counts. No real data, credentials, persistent storage, file imports, downloads or stock application.");
writeFileSync(new URL('inventory-count-test-6-portal.html',import.meta.url),html);
console.log(JSON.stringify({bytes:Buffer.byteLength(html),sha256:createHash('sha256').update(html).digest('hex'),scriptHashes:[...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/g)].map(m=>createHash('sha256').update(m[1]).digest('base64'))}));
