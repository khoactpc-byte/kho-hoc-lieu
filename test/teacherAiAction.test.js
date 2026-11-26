import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the real teacher AI action returns permission errors and queue results instead of silently doing nothing',async()=>{
  const source=readFileSync('src/App.jsx','utf8'),start=source.indexOf('  const runAiGradingForSubmission = async');
  const expression=source.slice(start,source.indexOf('\n  const openEssayExternalAi',start)).trim().replace(/^const runAiGradingForSubmission = /,'').replace(/;$/,'');
  const submission={id:'paper',fileId:'file',grade:'6',subject:'Toán'};
  const run=async(overrides={},paper=submission)=>{
    const requests=[],notifications=[],busy=[];
    const context={allHandwrittenSubmissions:[submission],canWriteCurrentSchoolYear:true,isContentForCurrentCampus:()=>true,teacherCanUseScope:()=>true,
      setGradingSubmissionId:value=>busy.push(value),showNotification:(...args)=>notifications.push(args),requestEssayWork:async(action,payload)=>{requests.push([action,payload]);return {status:'queued'};},...overrides};
    const action=Function(...Object.keys(context),`return (${expression});`)(...Object.values(context));
    return {result:await action(paper),requests,notifications,busy};
  };
  for(const options of [{canWriteCurrentSchoolYear:false},{isContentForCurrentCampus:()=>false},{teacherCanUseScope:()=>false}]) {
    const result=await run(options);assert.equal(result.result.status,'error');assert.ok(result.result.message);assert.equal(result.requests.length,0);
  }
  assert.equal((await run({}, {id:'missing-file'})).result.status,'error');
  const queued=await run();assert.equal(queued.result.status,'queued');assert.deepEqual(queued.requests,[['queue',{id:'paper',retry:true,fileId:'file',submittedAt:0}]]);assert.deepEqual(queued.busy,['paper','']);
  const failed=await run({requestEssayWork:async()=>{throw new Error('Máy chủ chưa sẵn sàng');}});assert.equal(failed.result.status,'error');assert.match(failed.result.message,/chưa sẵn sàng/);assert.deepEqual(failed.busy,['paper','']);
});
