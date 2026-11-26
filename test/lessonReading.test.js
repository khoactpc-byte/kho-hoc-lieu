import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { formatLessonReading } from '../src/utils/lessonReading.js';
import { createLessonPresentationTools } from '../src/utils/lessonPresentation.js';
import { createLessonAnswerTools } from '../src/utils/lessonAnswers.js';
import { quizMathParts } from '../src/utils/quizMath.js';

test('uses a neutral detailed-solution heading for imported lessons', () => {
  const page = new JSDOM('<main><h3>2. LỜI GIẢI CHI TIẾT TỪNG BƯỚC CHO HỌC SINH GDTX:</h3><h3>Lời giải chi tiết cho học sinh GDTX</h3><p>Nội dung bài học.</p></main>');
  try {
    const root = page.window.document.querySelector('main');
    formatLessonReading(root);
    assert.deepEqual([...root.querySelectorAll('h3')].map(x => x.textContent), ['2. Lời giải chi tiết:', 'Lời giải chi tiết']);
    assert.equal(root.querySelector('p').textContent, 'Nội dung bài học.');
  } finally { page.window.close(); }
});

test('shortens example wording and headings and puts each equivalent step on a new line', () => {
  const page = new JSDOM('<main><h3>2. Lời giải mẫu trình bày theo chuỗi phương trình tương đương (⇔):</h3><p>Ví dụ trực tiếp: Tìm x.</p><p>Trình bày bài làm: 3x - 5 = 10 ⇔ 3x = 10 + 5 ⇔ 3x = 15 ⇔ x = 5.</p></main>');
  try {
    const root = page.window.document.querySelector('main');
    formatLessonReading(root);
    assert.equal(root.querySelector('h3').textContent, '2. Lời giải mẫu:');
    assert.equal(root.querySelector('p').textContent, 'Ví dụ: Tìm x.');
    const chain = root.querySelector('.lesson-equivalence-chain');
    assert.equal(chain.querySelectorAll('br').length, 4);
    assert.deepEqual(chain.innerHTML.split('<br>').map(x => x.trim()), ['Trình bày bài làm:', '3x - 5 = 10', '⇔ 3x = 10 + 5', '⇔ 3x = 15', '⇔ x = 5.']);
    const once = root.innerHTML;
    assert.deepEqual(formatLessonReading(root), { wordingChanges: 0, chains: 0, lineBreaks: 0 });
    assert.equal(root.innerHTML, once);
  } finally { page.window.close(); }
});

test('preserves fractions, emphasis, attachments, independent conditions and private answer access', () => {
  const page = new JSDOM(String.raw`<main><h3>1. Lý thuyết &amp; Ví dụ trực tiếp từng dòng công thức:</h3><p><strong class="lesson-concept-label">Quy tắc:</strong> Giữ nguyên.</p><p>Ví dụ trực tiếp: \(x-\frac{3}{4}=\frac{1}{2}\) ⇔ \(x=\frac{1}{2}+\frac{3}{4}\) ⇔ \(x=\frac{5}{4}\).</p><p>1) a cắt (O) ⇔ d &lt; R. 2) a tiếp xúc (O) ⇔ d = R.</p><figure><img src="data:image/png;base64,YQ==" alt="Hình"></figure><section data-lesson-answer="true" data-student-visible="false" class="teacher-only"><p>x+1=3 ⇔ x=3-1 ⇔ x=2.</p></section></main>`);
  try {
    const root = page.window.document.querySelector('main');
    const math = [...root.textContent.matchAll(quizMathParts)].map(x => x[0]);
    const figure = root.querySelector('figure').outerHTML, condition = root.querySelectorAll('p')[2].outerHTML;
    formatLessonReading(root);
    assert.deepEqual([...root.textContent.matchAll(quizMathParts)].map(x => x[0]), math);
    assert.equal(root.querySelector('strong').textContent, 'Quy tắc:');
    assert.equal(root.querySelector('h3').textContent, '1. Lý thuyết & Ví dụ:');
    assert.equal(root.querySelector('figure').outerHTML, figure);
    assert.equal(root.querySelectorAll('p')[2].outerHTML, condition);
    assert.equal(root.querySelector('section p').querySelectorAll('br').length, 2);
    assert.equal(createLessonAnswerTools(page.window).studentHtml(root.innerHTML).includes('x+1=3'), false);
  } finally { page.window.close(); }
});

test('aligns a complete TeX chain without splitting fractions or already aligned systems', () => {
  const system = String.raw`\(\begin{aligned}&\begin{cases}x+y=4\\x-y=2\end{cases}\\&\Leftrightarrow x=3\end{aligned}\)`;
  const page = new JSDOM(String.raw`<main><p>\(x=\frac{1}{2}\Leftrightarrow 2x=1\Leftrightarrow x=0{,}5\)</p><p>${system}</p></main>`);
  try {
    const root = page.window.document.querySelector('main');
    formatLessonReading(root);
    assert.ok(root.querySelector('p').textContent.includes(String.raw`\begin{aligned}x&=\frac{1}{2}\\\Leftrightarrow 2x&=1\\\Leftrightarrow x&=0{,}5\end{aligned}`));
    assert.equal(root.querySelectorAll('p')[1].textContent, system);
  } finally { page.window.close(); }
});

test('presentation normalization preserves line breaks and shortened titles when repeated', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createLessonPresentationTools(page);
    const source = '<h3>2. Ví dụ mẫu (Trình bày ⇔):</h3><p>Ví dụ trực tiếp: x+5=12 ⇔ x=12-5 ⇔ x=7.</p>';
    const first = tools.format(source).html;
    assert.equal(tools.format(first).html, first);
    assert.ok(first.includes('2. Ví dụ mẫu:'));
    assert.equal(first.includes('trực tiếp'), false);
  } finally { page.close(); }
});

test('closing parentheses in equations are not mistaken for numbered geometric conditions', () => {
  const page = new JSDOM('<main><p>2(x + 3) - 4 = 10 ⇔ 2(x + 3) = 14 ⇔ x + 3 = 7 ⇔ x = 4.</p><p>x+5=12<br> ⇔ x=12-5<br> ⇔ x=7.</p></main>');
  try {
    const root = page.window.document.querySelector('main');
    formatLessonReading(root);
    assert.equal(root.querySelectorAll('p')[0].querySelectorAll('br').length, 3);
    assert.equal(root.querySelectorAll('p')[1].querySelectorAll('br').length, 2);
    assert.equal(root.querySelectorAll('.lesson-equivalence-chain').length, 2);
  } finally { page.window.close(); }
});
