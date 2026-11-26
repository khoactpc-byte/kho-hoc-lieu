import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createLessonSupportTools} from '../src/utils/lessonSupport.js';
import {createLessonPresentationTools,lessonRevisionPayload} from '../src/utils/lessonPresentation.js';
import {createLessonAnswerTools} from '../src/utils/lessonAnswers.js';
import {lessonAssistantPayload} from '../src/utils/lessonAssistant.js';
import {LESSON_PRACTICE_DIFFICULTIES, requestedLessonPracticeCount, resolveLessonSupportPractice} from '../src/utils/lessonPractice.js';

const exercises=Array.from({length:5},(_,index)=>({question:`Tìm x ở bài mới ${index+1}: [BS](x+${index+1}=${index+3}[BS]).`,solutionHtml:`<p>Gợi ý: Trừ ${index+1} ở hai vế.</p><p>Lời giải chi tiết</p><p>[BS](x=2[BS]).</p><p>Vậy nghiệm là 2.</p>`}));
const instruction='Thêm 5 bài tập tự luyện từ dễ đến khó.';

test('empty support keeps proofreading rules; explicit support permits five new exercises with a separate response field',()=>{
  const blocks=[{id:'text-0',text:'Bất phương trình'}];
  const review=lessonRevisionPayload(blocks);
  assert.match(review.systemInstruction.parts[0].text,/Không thêm kiến thức, bài tập hoặc dữ kiện mới/);
  const support=lessonRevisionPayload(blocks,{subject:'Toán',grade:'9',instruction});
  assert.doesNotMatch(support.systemInstruction.parts[0].text,/Không thêm kiến thức, bài tập hoặc dữ kiện mới/);
  assert.match(support.systemInstruction.parts[0].text,/ĐƯỢC bổ sung bài tập/);
  const sent=JSON.parse(support.contents[0].parts[0].text);assert.equal(sent.practiceCount,5);assert.equal(sent.teacherRequest,instruction);
  assert.equal(requestedLessonPracticeCount('Sửa lỗi trong 5 bài đã có.'),null);
  assert.equal(requestedLessonPracticeCount('Soạn lại 5 bài đã có.'),null);
  assert.equal(requestedLessonPracticeCount('Thêm năm bài từ dễ đến khó.'),5);
  assert.equal(requestedLessonPracticeCount('Thêm mười câu hỏi ôn tập.'),10);
  assert.throws(()=>lessonRevisionPayload(blocks,{instruction:'Thêm 11 bài tự luyện.'}),/1 đến 10/);
  const selected=lessonAssistantPayload({text:'2x>6'},{action:'practice',count:10});assert.equal(JSON.parse(selected.contents[0].parts[0].text).practiceCount,10);
});

test('quick practice sends 1–10 questions and difficulty with the full week; unset options leave freeform requests unchanged',()=>{
  const blocks=[{id:'text-0',text:'Bài 1: Phương trình'},{id:'text-1',text:'Bài 2: Bất phương trình'}];
  for(let count=1;count<=10;count++)for(const {value:practiceDifficulty} of LESSON_PRACTICE_DIFFICULTIES) {
    const payload=lessonRevisionPayload(blocks,{practiceCount:String(count),practiceDifficulty});
    const sent=JSON.parse(payload.contents[0].parts[0].text);
    assert.deepEqual(sent,{blocks,teacherRequest:'',practiceCount:count,practiceScope:'whole_week',practiceDifficulty});
    assert.match(payload.systemInstruction.parts[0].text,/bao quát toàn bộ nội dung của tuần/);
    assert.match(payload.systemInstruction.parts[0].text,/mixed = hỗn hợp, sắp xếp từ dễ đến khó/);
  }
  const combined=lessonRevisionPayload(blocks,{instruction:'Thêm 5 bài, ưu tiên câu hỏi thực tế.',practiceCount:'10',practiceDifficulty:'mixed'});
  const combinedRequest=JSON.parse(combined.contents[0].parts[0].text);
  assert.equal(combinedRequest.practiceCount,10);assert.equal(combinedRequest.teacherRequest,'Thêm 5 bài, ưu tiên câu hỏi thực tế.');
  const freeform='Thêm ví dụ về cách chuyển vế.';
  assert.deepEqual(JSON.parse(lessonRevisionPayload(blocks,{instruction:freeform,practiceCount:'',practiceDifficulty:''}).contents[0].parts[0].text),{blocks,teacherRequest:freeform});
  assert.deepEqual(JSON.parse(lessonRevisionPayload(blocks,{practiceCount:'',practiceDifficulty:'mixed'}).contents[0].parts[0].text),{blocks},'difficulty alone must not silently generate exercises');
  assert.equal(resolveLessonSupportPractice('Thêm 8 câu ôn tập.').practiceCount,8);
  assert.throws(()=>resolveLessonSupportPractice('',{practiceCount:11}),/1 đến 10/);
  assert.throws(()=>resolveLessonSupportPractice('',{practiceCount:0}),/1 đến 10/);
  assert.throws(()=>resolveLessonSupportPractice('',{practiceCount:1.5}),/1 đến 10/);
  assert.throws(()=>resolveLessonSupportPractice('',{practiceCount:3,practiceDifficulty:'unknown'}),/Mức độ/);
});

test('ten quick questions work without a freeform request, stay private and can be deselected without losing the chosen count',()=>{
  const w=new JSDOM('').window;
  try {
    const support=createLessonSupportTools(w),presentation=createLessonPresentationTools(w),answers=createLessonAnswerTools(w);
    const html=presentation.format('<h3>Bài đầu tuần</h3><p>Nội dung lý thuyết.</p><h3>Bài cuối tuần</h3><p>Nội dung ôn tập.</p>').html;
    const ten=Array.from({length:10},(_,index)=>({question:`Câu ôn tập ${index+1}: 2+${index} bằng bao nhiêu?`,solutionHtml:`<p>Gợi ý: Cộng ${index} vào 2.</p><p>Lời giải chi tiết</p><p>2+${index}=${index+2}.</p>`}));
    const value={changes:[],additions:[{exercises:ten}],warnings:[]},options={practiceCount:'10',practiceDifficulty:'mixed'};
    const result=support.apply(html,value,options),root=w.document.createElement('div');root.innerHTML=result.html;
    assert.match(root.textContent,/Bài đầu tuần/);assert.match(root.textContent,/Bài cuối tuần/);
    assert.equal(root.querySelectorAll('section h3').length,1);assert.equal(root.querySelector('section h3').textContent,'Bài tập tự luyện');
    assert.equal(root.querySelectorAll('[data-lesson-answer] > div').length,10);
    assert.doesNotMatch(answers.studentHtml(result.html),/Lời giải chi tiết/);
    assert.match(answers.studentHtml(result.html),/Câu ôn tập 10/);
    assert.equal(support.apply(html,value,{...options,selectedIds:[]}).html,html);
    assert.equal(support.apply(html,value,{...options,selectedIds:['addition-0']}).html,result.html);
    assert.throws(()=>support.apply(html,{...value,additions:[{exercises:ten.slice(0,9)}]},options),/đủ 10 bài/);
    assert.throws(()=>support.apply(html,{...value,additions:[{exercises:[...ten,ten[0]]}]},options),/quá 10 bài/);
  } finally {w.close();}
});

test('five appended exercises preserve original source, keep solutions private, and toggle without duplicates',()=>{
  const w=new JSDOM('').window;
  try {
    const presentation=createLessonPresentationTools(w),support=createLessonSupportTools(w),answers=createLessonAnswerTools(w);
    const original=presentation.format('<h3>Bài gốc</h3><p>Giải x+1=3.</p><img src="data:image/png;base64,aGVsbG8=" alt="Hình gốc"><table><tbody><tr><td>Dữ kiện gốc</td></tr></tbody></table><div class="teacher-only" data-lesson-answer="true"><p>Đáp án cũ.</p></div>').html;
    const response={changes:[],additions:[{exercises}],warnings:[]};
    const result=support.apply(original,response,{instruction});
    const root=w.document.createElement('div');root.innerHTML=result.html;
    assert.equal(root.querySelectorAll('img').length,1);assert.equal(root.querySelector('table').textContent,'Dữ kiện gốc');assert.match(root.textContent,/Đáp án cũ/);
    assert.equal(root.querySelectorAll('[data-lesson-answer]').length,2);
    for(let i=1;i<=5;i++)assert.match(root.textContent,new RegExp(`bài mới ${i}`));
    assert.ok(result.changes[0].selected);assert.equal(result.changes[0].kind,'Bổ sung 5 bài tự luyện');
    const student=answers.studentHtml(result.html);assert.ok(!student.includes('x=2'));assert.ok(!student.includes('Đáp án cũ'));assert.match(student,/bài mới 5/);
    assert.equal(support.apply(original,response,{instruction,selectedIds:[]}).html,original);
    assert.equal(support.apply(original,response,{instruction,selectedIds:['addition-0']}).html,result.html);
  } finally {w.close();}
});

test('support validates exercise counts and unsafe additions before changing the lesson, while still reviewing existing formulas',()=>{
  const w=new JSDOM('').window;
  try {
    const support=createLessonSupportTools(w),presentation=createLessonPresentationTools(w),html=presentation.format('<p>x+1=3</p>').html;
    assert.throws(()=>support.apply(html,{changes:[],additions:[{exercises}],warnings:[]}),/ngoài yêu cầu/);
    assert.throws(()=>support.apply(html,{changes:[],additions:[{exercises:exercises.slice(0,3)}],warnings:[]},{instruction}),/đủ 5 bài/);
    assert.throws(()=>support.apply(html,{changes:[],additions:[{html:'<script>alert(1)</script>'}],warnings:[]},{instruction:'Thêm ví dụ.'}),/không phù hợp/);
    assert.throws(()=>support.apply(html,{changes:[],additions:[{html:3,exercises}],warnings:[]},{instruction}),/cấu trúc/);
    const block=presentation.blocks(html)[0],value={changes:[{id:block.id,before:block.text,after:'x+1=4',reason:'Đối chiếu số liệu.'}],additions:[],warnings:[]};
    const reviewed=support.apply(html,value,{instruction:'Kiểm tra 5 bài đã có.'});assert.equal(reviewed.html,html);assert.equal(reviewed.changes[0].selected,false);
    assert.match(support.apply(html,value,{instruction:'Kiểm tra 5 bài đã có.',selectedIds:[block.id]}).html,/x\+1=4/);
  } finally {w.close();}
});
