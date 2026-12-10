import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const html = await readFile(new URL('../index.html', import.meta.url),'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script,'page script is present');
class Element { constructor(value=''){this.value=value;this.style={};this.textContent='';this.innerHTML='';this.disabled=false;this.hidden=false;this.onclick=null;this.closed=false;} }
function environment() {
  const elements = new Map();
  const get = (id,value='') => { if (!elements.has(id)) elements.set(id,new Element(value)); return elements.get(id); };
  for (const [id,value] of [['loading',''],['itemsBody',''],['generateBtn',''],['printError',''],['templateSelect','Avery_5960'],['startRow','1'],['startCol','1'],['customText',''],['qty-0','3'],['soQty-0','1'],['custName-0','Sample Customer']]) get(id,value);
  const posts=[];
  const popups=[];
  const win={location:{search:'?poId=TEST'},URL:{createObjectURL:()=> 'blob:sample',revokeObjectURL:()=>{}},open:(url)=>{const p={opener:{},location:{href:url},closed:false,close(){this.closed=true}};popups.push(p);return p;}};
  const fetch=async (url,options={})=>{
    if(url==='/api/templates') return {ok:true,status:200,json:async()=>[{id:'Avery_5960',name:'Avery 5960'}]};
    if(url==='/api/po/TEST/data') return {ok:true,status:200,json:async()=>[{name:'<img src=x onerror="window.__xss=1"> Model Kit',sku:'0000412305',qty:3,autoSoQty:1,autoCustomerName:'Sample Customer',price:'$8.99'}]};
    if(url==='/api/labels/generate') {posts.push(JSON.parse(options.body));return {ok:true,status:200,blob:async()=>new Blob(['%PDF-1.4'])};}
    throw new Error('unexpected request '+url);
  };
  runInNewContext(script,{URLSearchParams,document:{getElementById:id=>get(id)},window:win,fetch,console,setTimeout:()=>0,Blob,alert:()=>{}});
  return {elements,get,posts,popups,win};
}
test('Avery label page validates entries and opens the existing PDF flow safely', async () => {
const {get,posts,popups}=environment();
await new Promise(resolve=>setTimeout(resolve,0));
assert.match(get('itemsBody').innerHTML,/&lt;img src=x onerror=/,'source text is escaped before rendering');
assert.doesNotMatch(get('itemsBody').innerHTML,/<img src=x/,'untrusted product text cannot create markup');
get('qty-0').value='1.5';
await get('generateBtn').onclick();
assert.match(get('printError').textContent,/whole number/,'fractional qty is rejected');
assert.equal(posts.length,0);
get('qty-0').value='1'; get('soQty-0').value='2';
await get('generateBtn').onclick();
assert.match(get('printError').textContent,/Special-order quantity/,'special qty cannot exceed total');
assert.equal(posts.length,0);
get('soQty-0').value='1'; get('custName-0').value='  ';
await get('generateBtn').onclick();
assert.match(get('printError').textContent,/customer name/,'special labels require a customer');
assert.equal(posts.length,0);
get('custName-0').value='Sample Customer'; get('startRow').value='';
await get('generateBtn').onclick();
assert.match(get('printError').textContent,/Start row/,'blank position is rejected, not defaulted');
assert.equal(posts.length,0);
get('startRow').value='3'; get('qty-0').value='2';
await get('generateBtn').onclick();
assert.equal(posts.length,1,'valid request reaches the existing PDF endpoint once');
assert.equal(posts[0].startRow,3); assert.equal(posts[0].items[0].qty,2); assert.equal(posts[0].items[0].soQty,1);
assert.equal(popups.length,1,'valid click opens a tab synchronously before awaiting the PDF');
assert.equal(popups[0].opener,null,'PDF tab is opener-isolated');
assert.equal(popups[0].location.href,'blob:sample');


});
