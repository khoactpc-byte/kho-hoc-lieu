import test from 'node:test';
import assert from 'node:assert/strict';
import {essayBatchEligibility,essayBatchKey,queueEssayBatch} from '../src/utils/essayBatch.js';

const row=(id,patch={})=>({key:id,student:{fullName:'Mẫu '+id},essay:{id,fileId:'file-'+id,submittedAt:1,...patch}});
test('batch selects only valid essays needing AI, and regrading is explicit',()=>{
  assert.equal(essayBatchEligibility({key:'mc'}).eligible,false);
  assert.equal(essayBatchEligibility(row('missing',{fileId:''})).eligible,false);
  assert.equal(essayBatchEligibility(row('graded',{aiStatus:'graded'})).eligible,false);
  assert.equal(essayBatchEligibility(row('approved',{status:'teacher_reviewed'})).eligible,false);
  assert.equal(essayBatchEligibility(row('approved',{status:'teacher_reviewed'}),{regrade:true}).retry,true);
  assert.equal(essayBatchEligibility(row('running',{aiStatus:'grading',aiStartedAt:Date.now()}),{regrade:true}).eligible,false);
  assert.equal(essayBatchEligibility(row('stalled',{aiStatus:'grading',aiStartedAt:1}),{now:300000}).retry,true);
  assert.notEqual(essayBatchKey(row('one')),essayBatchKey(row('one',{fileId:'new-file'})));
});

test('batch queues each essay once with bounded concurrency and reports partial failures, without approving or sending grades',async()=>{
  const records=Array.from({length:6},(_,i)=>row('e'+i)),before=structuredClone(records),calls=[];let active=0,maximum=0;
  const result=await queueEssayBatch([...records,records[0],{key:'mc'}],async(essay,options)=>{
    calls.push({id:essay.id,options});active++;maximum=Math.max(maximum,active);
    await new Promise(resolve=>setImmediate(resolve));active--;
    return essay.id==='e2'?{status:'error',message:'Mẫu lỗi mạng'}:{status:'queued'};
  });
  assert.equal(maximum,2);assert.equal(calls.length,6);assert.equal(result.accepted.length,5);assert.equal(result.failed.length,1);assert.equal(result.failed[0].row.essay.id,'e2');assert.equal(result.remaining,0);
  for(const call of calls)assert.deepEqual(call.options,{silent:true,retry:false,batch:true});
  assert.deepEqual(records,before,'batch does not edit grades, feedback or view receipts');
});

test('stopping a batch leaves accepted jobs running but does not enqueue the remaining papers',async()=>{
  let keepGoing=true,calls=0;
  const result=await queueEssayBatch([1,2,3,4,5].map(id=>row(String(id))),async()=>{calls++;await new Promise(resolve=>setImmediate(resolve));return {status:'queued'};},
    {shouldContinue:()=>keepGoing,onProgress:progress=>{if(progress.completed)keepGoing=false;}});
  assert.equal(calls,2);assert.equal(result.accepted.length,2);assert.equal(result.remaining,3);
});
