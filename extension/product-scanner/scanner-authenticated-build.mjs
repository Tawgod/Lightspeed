// Build the exact local-review-only release from the approved shared client.
// The resulting public HTML contains no records. It enables local processing
// only after the shared current session reports scanner assigned.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const client=readFileSync(process.argv[2],'utf8');
const gitBlob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
if(gitBlob(client)!=='4eccdd491789e1951011aab9d8279db4e4cf100d')throw Error('Exact HC-TOOL-AUTH/1 client required');
const strip=s=>s.replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const unit=(s,names)=>'(()=>{\n'+strip(s)+'\nreturn {'+names.join(',')+'};\n})()';
const declarations=[
 ['createSharedToolSession',client],
 ['createScannerLookup',read('scanner-lookup.mjs')],
 ['createPublicScannerLookup',read('scanner-public-lookup.mjs')],
 ['mountScannerLookup',read('scanner-lookup-ui.mjs')],
 ['parseDelimited,classifyDocument,suggestColumnMapping,validateIntakeTemplate,previewDocumentRows,DOCUMENT_FIELDS,DOCUMENT_INTAKE_VERSION',read('document-intake.mjs')],
 ['mountProductScanner',read('scanner-operational.mjs')],
 ['mountAuthenticatedScannerPage',read('scanner-authenticated-page.mjs')]
];
const script="'use strict';\n(()=>{\n"+declarations.map(([n,s])=>'const {'+n+'}='+unit(s,n.split(','))+';').join('\n')+"\nmountAuthenticatedScannerPage({root:document.querySelector('main.scanner-operational'),status:document.querySelector('#scanner-session-status'),createSession:createSharedToolSession,releaseOperations:[],localDocumentReview:true});\n})();";
if(/<\/script/i.test(script))throw Error('Unsafe inline bundle');
new Script(script,{filename:'scanner-authenticated.inline.js'});
const hash=createHash('sha256').update(script).digest('base64');
const shell=read('Product_Scanner_Shell.html').replace('Shared employee sign-in and catalog access are not connected. Explore the tool and choose local format settings. Actual product lookup, supplier document review and business actions require an authorized session. No business data is loaded.','Use the shared employee sign-in. Local document review opens only for assigned Scanner access. Catalog lookup and business actions remain unavailable. No business data is loaded.');
const csp="default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'sha256-x8V/+8zDr8K54sFaktYRWC36RPu6P7JW/7DjjwJaOlg='; connect-src https://timcorp-projects.com/HobbyCorner/private/session; img-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
const notice='<aside data-hc-scanner-session><p id="scanner-session-status" role="status" aria-live="polite">Checking shared employee sign-in…</p><p><a href="/HobbyCorner/">Hobby Corner sign-in</a></p></aside>';
const html=shell.replace(/(<meta http-equiv="Content-Security-Policy" content=")[^"]+(">)/,(_m,a,b)=>a+csp+b).replace('<main class="scanner-operational">',notice+'<main class="scanner-operational">').replace('</body>', '<script>'+script+'</script></body>');
if(html===shell||!html.includes(notice)||!html.includes(csp))throw Error('Scanner owner shell changed');
const manifest={path:'/HobbyCorner/tools/product-scanner/',type:'text/html',csp:csp+"; frame-ancestors 'none'",sha256:createHash('sha256').update(html).digest('hex')};
writeFileSync(new URL('Product_Scanner_Authenticated.html',import.meta.url),html);
writeFileSync(new URL('scanner-authenticated-policy.json',import.meta.url),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({bytes:Buffer.byteLength(html),blob:gitBlob(html),scriptSha256:hash,...manifest}));
