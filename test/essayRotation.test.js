import test from 'node:test';
import assert from 'node:assert/strict';
import { essayPointFromView, essayRotationLayout, normalizeEssayRotation } from '../src/utils/essayRotation.js';

test('rotated pointer positions map back to the same original annotation point',()=>{
  for(const [turns,x,y] of [[0,.2,.3],[1,.7,.2],[2,.8,.7],[3,.3,.8],[-1,.3,.8],[5,.7,.2]]) assert.deepEqual(essayPointFromView(x,y,turns),{x:200,y:300});
  assert.deepEqual(essayPointFromView(-1,2,1),{x:1000,y:1000});
  assert.equal(normalizeEssayRotation(-4),0);
});

test('quarter-turn layouts swap page dimensions and keep the entire page within the frame',()=>{
  assert.deepEqual(essayRotationLayout(1200,800,1),{aspectRatio:2/3,width:'150%',transform:'rotate(90deg) translateY(-100%)'});
  assert.equal(essayRotationLayout(800,1200,3).aspectRatio,1.5);
  assert.equal(essayRotationLayout(800,1200,2).width,'100%');
  assert.equal(essayRotationLayout(0,0,0).aspectRatio,1);
});
