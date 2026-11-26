import test from 'node:test';
import assert from 'node:assert/strict';
import {createEssayBackgroundHandler} from '../netlify/functions/essay-ai-background.mjs';
import {createEssayScheduledHandler,config} from '../netlify/functions/essay-ai-scheduled.mjs';

test('minute schedule starts authenticated discovery/draining, without requiring a browser or picking a particular student',async()=>{
  const calls=[];await createEssayScheduledHandler({dispatch:async ids=>calls.push(ids)})();assert.deepEqual(calls,[[]]);assert.equal(config.schedule,'* * * * *');
  let created=0,scanned=false,served=false;
  const worker=createEssayBackgroundHandler({workerToken:()=> 'fixture-secret',createService:()=>{created++;return {recoverUnqueued:async()=>{scanned=true;},pendingIds:async()=>served?[]:['fixture-paper'],grade:async id=>{assert.equal(scanned,true);assert.equal(id,'fixture-paper');served=true;return {status:'done'};}};}});
  assert.equal((await worker({httpMethod:'POST',headers:{},body:JSON.stringify({ids:[],recover:true})})).statusCode,403);assert.equal(created,0);
  assert.equal((await worker({httpMethod:'POST',headers:{'x-essay-worker':'fixture-secret'},body:JSON.stringify({ids:[],recover:true})})).statusCode,200);
  assert.equal(scanned,true);assert.equal(served,true);
});
