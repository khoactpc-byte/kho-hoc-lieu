import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {alignLessonMathSource,prepareLessonMathAlignment,alignRenderedLessonSteps} from '../src/utils/lessonMathAlignment.js';
import {createLessonSelectionTools} from '../src/utils/lessonSelection.js';

test('equation steps align on equals while keeping equivalence arrows and every operand',()=>{
  const source=String.raw`\(\begin{aligned}&3x-12=18\\&\Leftrightarrow 3x=18+12\\&\Leftrightarrow 3x=30\\&\Leftrightarrow x=10\end{aligned}\)`;
  const aligned=String.raw`\(\begin{aligned}3x-12&=18\\\Leftrightarrow 3x&=18+12\\\Leftrightarrow 3x&=30\\\Leftrightarrow x&=10\end{aligned}\)`;
  assert.equal(alignLessonMathSource(source),aligned);
  assert.equal(alignLessonMathSource(aligned),aligned);
  assert.equal(alignLessonMathSource(String.raw`\(3x-12=18\Leftrightarrow 3x=30\Leftrightarrow x=10\)`),String.raw`\(\begin{aligned}3x-12&=18\\\Leftrightarrow 3x&=30\\\Leftrightarrow x&=10\end{aligned}\)`);
  const arithmetic=String.raw`\[\begin{aligned}100:\{2[12+(8-5)]\}&=100:\{2[12+3]\}\\&=100:(2\cdot15)\\&=100:30\\&=\frac{10}{3}\end{aligned}\]`;
  assert.equal(alignLessonMathSource(arithmetic),arithmetic,'keep omitted left sides in arithmetic, without repeating the original expression');
});

test('nested signs, systems and deliberately spaced or multiple equation columns are preserved',()=>{
  const system=String.raw`\(\begin{aligned}&\begin{cases}x=y+1\\y=1\end{cases}\\&\Leftrightarrow\begin{cases}x=1+1\\y=1\end{cases}\\&\Leftrightarrow\begin{cases}x=2\\y=1\end{cases}\end{aligned}\)`;
  assert.equal(alignLessonMathSource(system),system);
  for(const source of [String.raw`\(\begin{array}{cc}a&b\\c&d\end{array}\)`,String.raw`\(\begin{aligned}x&=1&y&=2\\x&=3&y&=4\end{aligned}\)`,String.raw`\(\begin{aligned}x&=1\\[4pt]x&=2\end{aligned}\)`,String.raw`\(x=1\)`,String.raw`\(\text{a=b}\)`])assert.equal(alignLessonMathSource(source),source);
  assert.equal(alignLessonMathSource(String.raw`\(\begin{aligned}&\frac{a=b}{2}=c\\&x_{i=1}=d\end{aligned}\)`),String.raw`\(\begin{aligned}\frac{a=b}{2}&=c\\x_{i=1}&=d\end{aligned}\)`);
  assert.equal(alignLessonMathSource(String.raw`\(2x-6>0\Leftrightarrow 2x>6\Leftrightarrow x>3\)`),String.raw`\(\begin{aligned}2x-6&>0\\\Leftrightarrow 2x&>6\\\Leftrightarrow x&>3\end{aligned}\)`);
});

test('selectable rows use measured glyph widths, ignore inner equals, and retain independent click targets and source',()=>{
  const w=new JSDOM('').window;
  try {
    const source=String.raw`<p>\(\begin{aligned}3x-12&=18\\\Leftrightarrow 3x&=30\\\Leftrightarrow x&=10\end{aligned}\).</p>`,tools=createLessonSelectionTools(w);
    const plan=tools.plan(source),root=w.document.createElement('div');root.innerHTML=plan.annotatedHtml;
    prepareLessonMathAlignment(root);
    const steps=[...root.querySelectorAll('.lesson-math-step')];assert.equal(steps.length,3);assert.ok(steps.every(step=>step.dataset.lessonAlignRelation==='3D'));
    [50,60,32].forEach((left,index)=>{
      steps[index].innerHTML='<mjx-container><mjx-math><mjx-mfrac><mjx-mo><mjx-c class="mjx-c3D"></mjx-c></mjx-mo></mjx-mfrac><mjx-mo><mjx-c class="mjx-c3D"></mjx-c></mjx-mo></mjx-math></mjx-container>';
      steps[index].getBoundingClientRect=()=>({left:100,width:200});
      steps[index].querySelector('mjx-mfrac mjx-c').getBoundingClientRect=()=>({left:110,width:8});
      steps[index].querySelector('mjx-math > mjx-mo mjx-c').getBoundingClientRect=()=>({left:100+left,width:8});
    });
    alignRenderedLessonSteps(root);
    assert.deepEqual(steps.map(step=>step.style.getPropertyValue('--lesson-relation-offset')),['10.000px','0.000px','28.000px']);
    alignRenderedLessonSteps(root);assert.equal(steps[2].style.getPropertyValue('--lesson-relation-offset'),'28.000px');
    assert.ok(steps.every(step=>step.getAttribute('role')==='button'));
    const middle=plan.items.filter(item=>item.kind==='math')[1];
    const inserted=tools.insert(plan,tools.whole(plan,middle.id),'<p>Gợi ý: Cộng 12 vào cả hai vế.</p>','before');
    assert.doesNotMatch(inserted,/lesson-align-relation|lesson-relation-offset|mjx-container/,'rendered measurements never enter the saved source');
    assert.match(inserted,/3x-12/);assert.match(inserted,/3x=30/);assert.match(inserted,/x=10/);
  } finally {w.close();}
});
