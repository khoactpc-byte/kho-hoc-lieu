import test from 'node:test';
import assert from 'node:assert/strict';
import { essayCropFromPoints, essayCropLayout } from '../src/utils/essayCrop.js';
import { essayPointFromView, essayRotationLayout } from '../src/utils/essayRotation.js';
test('crop uses original page coordinates even when dragged backwards on a rotated page',()=>{
  const crop=essayCropFromPoints(essayPointFromView(.2,.8,1),essayPointFromView(.7,.3,1));
  assert.deepEqual(crop,{left:.3,top:.3,right:.8,bottom:.8});
  assert.equal(essayCropFromPoints({x:0,y:0},{x:10,y:100}),null);
  const style=essayCropLayout({left:.25,top:.1,right:.75,bottom:.6});
  assert.deepEqual(style,{width:'200%',left:'-50%',top:'-20%'});
  assert.equal(essayRotationLayout(1000*.5,1400*.5,1).aspectRatio,1.4);
});
