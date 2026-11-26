import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createLessonSelectionTools,splitLessonMathSteps} from '../src/utils/lessonSelection.js';

const chain=String.raw`\(\begin{aligned}2x-6&>0\\\Leftrightarrow 2x&>6\\\Leftrightarrow x&>3\end{aligned}\)`;
const system=String.raw`\(\begin{aligned}&\begin{cases}x=y+1\\y=1\end{cases}\\&\Leftrightarrow\begin{cases}x=1+1\\y=1\end{cases}\\&\Leftrightarrow\begin{cases}x=2\\y=1\end{cases}\end{aligned}\)`;
const fixture = callback => {const w=new JSDOM('').window;try {callback(createLessonSelectionTools(w),w);} finally {w.close();}};
test('selectable math rows keep each complete system together and do not split inner row breaks',()=>{
  const steps=splitLessonMathSteps(chain);assert.equal(steps.length,3);assert.match(steps[1],/2x>6/);
  const systems=splitLessonMathSteps(system);assert.equal(systems.length,3);
  assert.ok(systems.every(step=>step.includes('\\begin{cases}')&&step.includes('y=1')&&step.includes('\\\\')));
  const arithmetic=splitLessonMathSteps(String.raw`\(\begin{aligned}5(10+2)&=5\cdot10+5\cdot2\\&=50+10\\&=60\end{aligned}\)`);
  assert.match(arithmetic[1],/5\(10\+2\)\s*=50\+10/);
});
test('the middle row receives a paragraph without changing surrounding steps or the rest of the lesson',()=>fixture((tools,w)=>{
  const plan=tools.plan(`<h3>Đề bài</h3><p>${chain}</p><p>Vậy x lớn hơn 3.</p><img src="data:image/png;base64,fixture" alt="cũ">`);
  const maths=plan.items.filter(item=>item.kind==='math');assert.equal(maths.length,3);
  const selection=tools.whole(plan,maths[1].id);assert.match(tools.details(plan,selection).text,/2x>6/);
  const result=tools.insert(plan,selection,'<p>Cộng 6 vào hai vế.</p>','before');
  const root=w.document.createElement('div');root.innerHTML=result;
  assert.ok(root.textContent.indexOf('2x-6')<root.textContent.indexOf('Cộng 6'));
  assert.ok(root.textContent.indexOf('Cộng 6')<root.textContent.indexOf('2x>6'));
  assert.match(root.textContent,/x>3/);assert.equal(root.querySelector('img').alt,'cũ');
  assert.ok(!result.includes('data-lai-'));assert.ok(!result.includes('mjx-container'));
  const expanded=tools.wholeGroup(plan,selection);assert.equal(tools.selectedItems(plan,expanded).filter(item=>item.kind==='math').length,3);
  const reopened=tools.plan(result),again=reopened.items.find(item=>item.kind==='math'&&item.text.includes('2x>6'));
  const selectedAgain=tools.wholeGroup(reopened,tools.whole(reopened,again.id));
  assert.equal(tools.selectedItems(reopened,selectedAgain).filter(item=>item.kind==='math').length,3,'whole-chain selection still works after inserting prose between steps');
}));
test('terminal punctuation stays on the last selectable math row',()=>fixture((tools)=>{
  const plan=tools.plan(`<p>${chain}.</p>`),maths=plan.items.filter(item=>item.kind==='math');assert.ok(maths.at(-1).text.endsWith('\\).'));
  assert.ok(!plan.items.some(item=>item.kind==='text'&&item.text==='.'));
}));
test('text selection can insert before a word inside inline emphasis and preserves untouched TeX exactly',()=>fixture((tools,w)=>{
  const plan=tools.plan(`<p>Đầu <strong>đoạn cần sửa</strong> cuối.</p><p>${system}</p>`);
  const item=plan.items.find(item=>item.text==='đoạn cần sửa');
  const selection={startId:item.id,start:5,endId:item.id,end:8};
  assert.equal(tools.details(plan,selection).text,'cần');
  const html=tools.insert(plan,selection,'<p>Nội dung mới.</p>','replace');
  const root=w.document.createElement('div');root.innerHTML=html;
  assert.match(root.textContent,/đoạn Nội dung mới\. sửa/);assert.ok(root.textContent.includes(system));
  assert.equal(root.querySelector('p p'),null);
}));
test('private answer insertion remains inside the private wrapper; mixed public/private selection is rejected',()=>fixture((tools,w)=>{
  const plan=tools.plan('<p>Đề bài.</p><div class="teacher-only" data-lesson-answer="true" data-student-visible="false"><p>Lời giải: x=2.</p></div>');
  const privateItem=plan.items.find(item=>item.privacy),publicItem=plan.items.find(item=>!item.privacy);
  const html=tools.insert(plan,tools.whole(plan,privateItem.id),'<p>Giải thích riêng.</p>','before');
  const root=w.document.createElement('div');root.innerHTML=html;
  assert.match(root.querySelector('.teacher-only').textContent,/Giải thích riêng/);
  assert.equal(root.querySelector('[data-student-visible]').dataset.studentVisible,'false');
  assert.throws(()=>tools.details(plan,{...tools.whole(plan,publicItem.id),endId:privateItem.id,end:privateItem.text.length}),/cùng/);
}));
test('native text selection ignores MathJax glyphs when snapping a math boundary to the entire source step',()=>fixture((tools,w)=>{
  const plan=tools.plan(`<p>Chọn ${chain} nhé.</p>`),root=w.document.createElement('div');root.innerHTML=plan.annotatedHtml;w.document.body.append(root);
  const units=root.querySelectorAll('[data-lai-kind="math"]');units[1].innerHTML='<mjx-container><span>2x&gt;6</span></mjx-container>';
  const glyph=units[1].querySelector('span').firstChild,range=w.document.createRange();range.setStart(glyph,0);range.setEnd(glyph,2);
  const native=w.getSelection();native.removeAllRanges();native.addRange(range);
  const selected=tools.capture(root,plan,native);
  assert.equal(selected.startId,units[1].dataset.laiUnit);assert.equal(selected.start,0);
  assert.equal(selected.end,plan.items.find(item=>item.id===selected.endId).text.length);
}));
