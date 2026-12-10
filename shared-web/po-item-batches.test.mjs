import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchPoItemBatches} from './native-operational-reads.mjs';

test('PO details use bounded parallel batches and retain partial failures',async()=>{
  const ids=Array.from({length:101},(_,i)=>`item-${i}`);
  let active=0,max=0,calls=0;
  const get=async path=>{
    calls++;active++;max=Math.max(max,active);
    const selected=new URL(path,'https://example.invalid').searchParams.get('ids').split(',');
    await new Promise(resolve=>setImmediate(resolve));active--;
    if(selected.includes('item-20'))throw Error('unavailable');
    return {status:200,body:{data:[...selected.map(productId=>({productId})),{productId:'foreign'}]}};
  };
  const result=await fetchPoItemBatches({ids,get,isCurrent:()=>true,isValid:r=>r.status===200});
  assert.equal(calls,6);assert.equal(max,4);assert.equal(result.size,81);
  assert.equal(result.has('item-20'),false);assert.equal(result.has('foreign'),false);
});

test('invalidation prevents further batches or disclosure of late data',async()=>{
  const ids=Array.from({length:100},(_,i)=>`item-${i}`);let current=true,calls=0;
  const result=await fetchPoItemBatches({ids,isCurrent:()=>current,isValid:()=>true,get:async()=>{
    calls++;current=false;await new Promise(resolve=>setImmediate(resolve));return {body:{data:[]}};
  }});
  assert.equal(result,null);assert.equal(calls,4);
});
