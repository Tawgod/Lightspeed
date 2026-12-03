// Owner mount descriptor for the existing shared Web alpha.2 development package.
// Never mount this fixture in a real-data or production application.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const pin=Object.freeze({sourceRevision:'038a0f3a2bc696aada59cc8866fa819c0e54b44b',bytes:17610,sha256:'f0edba795d00e000c1456932d2f0834d3066d2a734433f1dbea854f7cd55a39c',script:'mKywKykmtDavZA9Q6F7mPmXfCCUqZiYeSFAuGgWYiaE='});
export function reviewedGeneralPreorderMount(){
 const html=readFileSync(new URL('./tests/fixtures/general-preorder-campaign-fictional.html',import.meta.url),'utf8');
 const sha256=createHash('sha256').update(html).digest('hex');
 const scriptHashes=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>createHash('sha256').update(m[1]).digest('base64'));
 if(Buffer.byteLength(html)!==pin.bytes||sha256!==pin.sha256||scriptHashes.length!==1||scriptHashes[0]!==pin.script)throw Error('Orders fixture revision mismatch');
 return Object.freeze({routeId:'preorders',owner:'Unified Orders',sourceRevision:pin.sourceRevision,mode:'fictional-only',html,sha256,scriptHashes:Object.freeze(scriptHashes)});
}
