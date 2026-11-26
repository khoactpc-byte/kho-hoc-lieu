import test from 'node:test';
import assert from 'node:assert/strict';
import {essayPageWidth,stepEssayZoom} from '../src/utils/essayZoom.js';

test('whole page fits both dimensions after a rotation or crop, while zoom buttons have smaller steps',()=>{
  const view={width:1200,height:600};
  assert.equal(essayPageWidth('fit',view,2/3),'400px');
  assert.equal(essayPageWidth('fit',view,1.5),'900px');
  assert.equal(essayPageWidth('fit',{width:300,height:600},1.5),'300px');
  assert.equal(essayPageWidth('fit',{width:0,height:0},2/3),'100%');
  assert.equal(essayPageWidth(25,view,2/3),'25%');
  assert.equal(essayPageWidth('width',view,2/3),'100%');
  assert.equal(stepEssayZoom('fit',-1,view,2/3),33);
  assert.equal(stepEssayZoom('fit',1,view,2/3),50);
  assert.equal(stepEssayZoom(25,-1,view,2/3),25);
  assert.equal(stepEssayZoom(200,1,view,2/3),200);
});
