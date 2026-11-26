import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyEssayAnnotations,validateEssayAnnotations,readEssayAnnotations,sameEssayAnnotations,quickEssayScores } from '../src/utils/essayAnnotations.js';
const submission={fileId:'original',submittedAt:123};
const ink={kind:'pen',color:'#dc2626',width:3,points:[{x:100,y:200},{x:120,y:230}]};
test('annotations are tied to the original upload, bounded and canonical, and retain zero-point grades',()=>{
  const value={...emptyEssayAnnotations(submission),pages:{1:[{...ink,ignored:'DROP'}],2:[{kind:'text',color:'#2563eb',width:2,points:[{x:0,y:1000}],text:'Thiếu bước ⇔.'}]}};
  const clean=validateEssayAnnotations(value,submission);
  assert.equal(clean.pages[1][0].ignored,undefined);assert.equal(clean.pages[2][0].text,'Thiếu bước ⇔.');
  assert.ok(sameEssayAnnotations(value,clean,submission));
  for(const bad of [{...value,fileId:'replacement'},{...value,submittedAt:124},{...value,pages:{0:[ink]}},{...value,pages:{1:[{...ink,points:[{x:-1,y:10}]}]}},{...value,pages:{1:Array(301).fill(ink)}}]) assert.throws(()=>validateEssayAnnotations(bad,submission));
  assert.deepEqual(readEssayAnnotations(value,{...submission,fileId:'new'}).pages,{});
  assert.deepEqual(quickEssayScores('5'),[0,1.25,2.5,3.75,5]);assert.deepEqual(quickEssayScores('bad'),[]);
  assert.equal(sameEssayAnnotations({...emptyEssayAnnotations(submission),pages:{1:[]}},undefined,submission),true,'undoing every mark restores the original review');
  assert.throws(()=>validateEssayAnnotations({...emptyEssayAnnotations(submission),pages:{1:Array.from({length:10},()=>({...ink,points:Array.from({length:1000},(_,i)=>({x:i,y:999-i}))}))}},submission),/quá lớn/);
});
