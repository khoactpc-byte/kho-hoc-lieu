import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createLessonPresentationTools,lessonRevisionPayload} from '../src/utils/lessonPresentation.js';
import {createLessonAssistantContentTools,lessonAssistantPayload} from '../src/utils/lessonAssistant.js';
import {pdfWeekPayload} from '../src/utils/lessonPdfImport.js';

const fixture=callback=>{const w=new JSDOM('').window;try{callback(createLessonPresentationTools(w),w);}finally{w.close();}};

test('history lesson gets a real title and nested dash/plus lists without changing its numbering or wording',()=>fixture((tools,w)=>{
  const html='<h3 style="font-size:16px;color:red">Bài 3: Phong trào văn hóa Phục hưng và cải cách tôn giáo</h3><h3>1. Những biến đổi về kinh tế, xã hội</h3><ul style="list-style:disc"><li>Từ cuối thế kỷ XIII, Tây Âu có nhiều thay đổi:</li></ul><p>+ Các công trường thủ công ra đời.</p><p>+ Quan hệ sản xuất tư bản chủ nghĩa xuất hiện.</p><ul><li>Giai cấp tư sản ra đời.</li></ul><h3>2. Phong trào văn hóa Phục hưng</h3><h3>a. Những thành tựu tiêu biểu</h3><ul><li>Văn học:</li><li>+ Thơ, tiểu thuyết, kịch.</li><li>+ Xuất hiện nhiều tác giả tiêu biểu.</li></ul><h3>b. Ý nghĩa và tác động</h3>';
  const result=tools.format(html,{subject:'Lịch sử và Địa lí'}),root=w.document.createElement('div');root.innerHTML=result.html;
  assert.match(root.querySelector('h2.lesson-title').textContent,/Bài 3:/);
  assert.deepEqual([...root.querySelectorAll('h3')].map(n=>n.textContent),['1. Những biến đổi về kinh tế, xã hội','2. Phong trào văn hóa Phục hưng']);
  assert.deepEqual([...root.querySelectorAll('h4')].map(n=>n.textContent),['a. Những thành tựu tiêu biểu','b. Ý nghĩa và tác động']);
  const list=root.querySelector('ul');assert.equal(list.children.length,2);assert.equal(list.firstElementChild.querySelectorAll('ul > li').length,2);
  assert.equal(root.querySelectorAll('ul ul > li').length,4);assert.doesNotMatch(root.textContent,/\+ /);
  assert.equal(root.querySelector('[style*="font-size"]'),null);assert.equal(root.querySelector('[style*="list-style"]'),null);assert.match(root.querySelector('.lesson-title').getAttribute('style'),/red/);
  assert.equal(tools.format(result.html,{subject:'Lịch sử và Địa lí'}).html,result.html,'normalizing twice keeps the same hierarchy');
}));

test('Roman, numbered and letter headings keep their existing labels with progressively smaller semantic levels',()=>fixture((tools,w)=>{
  const result=tools.format('<p>Bài 4: Ôn tập</p><h2>I. Kiến thức</h2><h3>1. Khái niệm</h3><h3>a) Đặc điểm</h3><p>Một câu bình thường.</p><h2>II. Luyện tập</h2>');
  const root=w.document.createElement('div');root.innerHTML=result.html;
  assert.equal(root.querySelectorAll('h2').length,1);assert.deepEqual([...root.querySelectorAll('h3')].map(n=>n.textContent),['I. Kiến thức','II. Luyện tập']);
  assert.equal(root.querySelector('h4').textContent,'1. Khái niệm');assert.equal(root.querySelector('h5').textContent,'a) Đặc điểm');assert.equal(root.querySelector('p').textContent,'Một câu bình thường.');
  assert.equal(tools.format(result.html).html,result.html);
}));

test('list conversion preserves algebraic signs, ordered exercises, protected answers, tables, images and inline emphasis',()=>fixture((tools,w)=>{
  const math=String.raw`\(x : y = \frac{3}{5}\)`;
  const protectedHtml='<div class="teacher-only" data-lesson-answer="true" data-student-visible="false"><p><strong>Đáp án cũ.</strong></p></div><table><tbody><tr><td>1,5 cm</td></tr></tbody></table><figure><img src="data:image/png;base64,YQ==" alt="Hình cũ"><figcaption>Hình minh họa.</figcaption></figure>';
  const source=`<p>- Định nghĩa: ${math}</p><p>+ Cách đọc: <em>phân số</em>.</p><p>- x + 1 = 3</p><p>+ a - b = c</p><ol start="4"><li value="7">Bài đã đánh số.</li></ol>${protectedHtml}`;
  const result=tools.format(source),root=w.document.createElement('div');root.innerHTML=result.html;
  assert.equal(root.querySelectorAll('ul > li').length,2);assert.equal(root.querySelector('ul ul em').textContent,'phân số');assert.ok(root.textContent.includes(math));
  assert.match(root.textContent,/- x \+ 1 = 3/);assert.match(root.textContent,/\+ a - b = c/);
  assert.equal(root.querySelector('ol').getAttribute('start'),'4');assert.equal(root.querySelector('ol li').getAttribute('value'),'7');
  const before=w.document.createElement('div');before.innerHTML=protectedHtml;
  for(const selector of ['.teacher-only','table','figure'])assert.equal(root.querySelector(selector).outerHTML,before.querySelector(selector).outerHTML);
  assert.equal(tools.format(result.html).html,result.html);
}));

test('prose spacing cleanup leaves numbers, names, URLs and TeX intact and removes whole-paragraph bold only',()=>fixture((tools,w)=>{
  const tex=String.raw`\(a : b = 1{,}5\quad\text{giữ  hai khoảng}\)`;
  const sentence='Quy tắc: Đây là phần diễn giải dài được lặp để kiểm tra cách nhấn đậm có chọn lọc và giữ nguyên đầy đủ các từ trong đoạn văn. ';
  const result=tools.format(`<p>Bài 5: Trình bày</p><p>Ghi chú  :Thời gian 12:30, độ dài 1,5 cm, tên M. Xéc-van-tét; email a@b.vn; URL https://example.com/a:b?q=1,2.</p><p>${tex}</p><p><strong>${sentence.repeat(2)}</strong></p><p><strong>Ví dụ:</strong> Xem hình.</p><p><strong>Lời giải chi tiết</strong></p>`);
  const root=w.document.createElement('div');root.innerHTML=result.html;
  assert.match(root.textContent,/Ghi chú: Thời gian 12:30, độ dài 1,5 cm, tên M\. Xéc-van-tét/);assert.match(root.textContent,/a@b\.vn/);assert.ok(root.textContent.includes('https://example.com/a:b?q=1,2.'));assert.ok(root.textContent.includes(tex));
  const long=[...root.querySelectorAll('p')].find(n=>n.textContent.startsWith('Quy tắc:'));assert.equal(long.querySelector('strong').textContent,'Quy tắc:');assert.equal(long.textContent,sentence.repeat(2));
  assert.equal([...root.querySelectorAll('strong')].some(n=>/^(?:Ví dụ:|Lời giải chi tiết)$/.test(n.textContent)),false);
}));

test('shared AI rules cover import, review and additions, while exercise fragments never acquire a lesson title',()=>fixture((tools,w)=>{
  const custom=lessonRevisionPayload([{id:'text-0',text:'Bài học'}],{instruction:'Thêm 3 câu ôn tập.'});
  for(const payload of [custom,lessonRevisionPayload([]),lessonAssistantPayload({text:'Nội dung chọn'},{action:'explain'}),pdfWeekPayload('YQ==',{grade:'7',subject:'Lịch sử'},{week:1,title:'Bài học',startPage:1,endPage:1})]) {
    const rules=[...payload.systemInstruction.parts,...payload.contents.flatMap(content=>content.parts)].filter(part=>part.text).map(part=>part.text).join('\n');
    assert.match(rules,/cấp chính dùng dấu -/);assert.match(rules,/ý nhỏ bên dưới dùng dấu \+/);assert.match(rules,/25–30%/);
  }
  assert.match(custom.systemInstruction.parts[0].text,/ĐƯỢC bổ sung bài tập/);
  const parsed=createLessonAssistantContentTools(w).parse(JSON.stringify({exercises:[{question:'Tính 1+1.',solutionHtml:'<p>Gợi ý: Cộng hai số.</p><p>Lời giải chi tiết</p><p>1+1=2.</p>'}],warnings:[]}),{action:'practice',count:1});
  const root=w.document.createElement('div');root.innerHTML=parsed.html;
  assert.equal(root.querySelector('.lesson-title'),null);assert.ok(root.querySelector('h4').textContent.includes('Bài 1.'));
  assert.equal(root.querySelector('[data-lesson-answer]').dataset.studentVisible,'false');
}));
