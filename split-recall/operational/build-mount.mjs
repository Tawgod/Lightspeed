import {readFileSync,writeFileSync} from 'node:fs';
const source=readFileSync(new URL('../../routes/orderSplit.js',import.meta.url),'utf8');
const start=source.indexOf('export function createSplitSharedReadConsumer(');
const end=source.indexOf('// Existing isolated fixture route may explicitly render the shared review UI');
if(start<0||end<=start)throw Error('Split review boundaries not found.');
const expected='// Generated from routes/orderSplit.js; use build-mount.mjs to refresh. No provider, credentials or direct network.\n'+source.slice(start,end).trimEnd()+'\n';
const target=new URL('./shared-review.generated.mjs',import.meta.url);
if(process.argv.includes('--check')){
  if(readFileSync(target,'utf8')!==expected)throw Error('Split mount is stale; regenerate from owned source.');
}else writeFileSync(target,expected,'utf8');
