import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { emphasizeLessonLabels } from '../src/utils/lessonEmphasis.js';
import { createLessonPresentationTools } from '../src/utils/lessonPresentation.js';

test('emphasizes cube identities and the sum of quadrilateral angles', () => {
  const page = new JSDOM('<main><p>• Lập phương của một tổng: Khai triển.</p><p>• Tổng hai lập phương: Phân tích.</p><p>• Tổng các góc trong một tứ giác: 360°.</p></main>');
  try {
    const root = page.window.document.querySelector('main');
    emphasizeLessonLabels(root);
    assert.deepEqual([...root.querySelectorAll('strong')].map(x => x.textContent), ['Lập phương của một tổng:', 'Tổng hai lập phương:', 'Tổng các góc trong một tứ giác:']);
  } finally { page.window.close(); }
});

test('concept names stand out while example and solution labels remain supporting text', () => {
  const page = new JSDOM(String.raw`<main><h2>TUẦN 2</h2><h3>1. Lý thuyết &amp; Ví dụ trực tiếp</h3><p>• Tính chất giao hoán: a + b = b + a</p><p><strong>Ví dụ trực tiếp:</strong> 15 + 25 = 25 + 15 = 40.</p><p>• Quy ước: \(a^{0} = 1\).</p><p>• Nhân hai lũy thừa cùng cơ số: \(a^{m}a^{n}=a^{m+n}\)</p><p><strong>Bài làm:</strong> A = 25 · 100 = 2500.</p><p><strong>Bài 1:</strong> Tính.</p><p><b>Ví dụ</b> được giáo viên nhấn mạnh riêng.</p></main>`);
  try {
    const root = page.window.document.querySelector('main'), text = root.textContent;
    const headings = [...root.querySelectorAll('h2,h3')].map(x => x.outerHTML);
    const result = emphasizeLessonLabels(root);
    assert.deepEqual(result, { concepts: 3, supportingLabels: 2 });
    assert.deepEqual([...root.querySelectorAll('.lesson-concept-label')].map(x => x.textContent), ['Tính chất giao hoán:', 'Quy ước:', 'Nhân hai lũy thừa cùng cơ số:']);
    assert.equal(root.textContent, text);
    assert.deepEqual([...root.querySelectorAll('h2,h3')].map(x => x.outerHTML), headings);
    assert.equal([...root.querySelectorAll('strong,b')].some(x => /^Ví dụ trực tiếp/.test(x.textContent)), false);
    assert.equal(root.querySelector('b').textContent, 'Ví dụ');
    assert.ok([...root.querySelectorAll('strong')].some(x => x.textContent === 'Bài 1:'));
    const once = root.innerHTML;
    assert.deepEqual(emphasizeLessonLabels(root), { concepts: 0, supportingLabels: 0 });
    assert.equal(root.innerHTML, once);
  } finally { page.window.close(); }
});

test('math punctuation, attachments, answer permissions and existing private emphasis are preserved', () => {
  const page = new JSDOM(String.raw`<main><p>• Công thức \(a : b\): \(\frac{a}{b}\)</p><p>• \(a : b = c\)</p><figure><img src="data:image/png;base64,YQ==" alt="Hình"></figure><table><tr><td><p><strong>Ví dụ trực tiếp:</strong> giữ bảng</p></td></tr></table><section data-lesson-answer="true" data-student-visible="false"><p><strong>Ví dụ trực tiếp:</strong> giữ đáp án</p></section></main>`);
  try {
    const root = page.window.document.querySelector('main'), text = root.textContent;
    const protectedHtml = [...root.querySelectorAll('figure,table,section')].map(x => x.outerHTML);
    emphasizeLessonLabels(root);
    assert.equal(root.querySelector('.lesson-concept-label').textContent, String.raw`Công thức \(a : b\):`);
    assert.equal(root.querySelectorAll('.lesson-concept-label').length, 1);
    assert.equal(root.textContent, text);
    assert.deepEqual([...root.querySelectorAll('figure,table,section')].map(x => x.outerHTML), protectedHtml);
  } finally { page.window.close(); }
});

test('presentation normalization keeps the same hierarchy when repeated or applied to old bold examples', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createLessonPresentationTools(page);
    const result = tools.format('<p>TUẦN 2: CÁC PHÉP TÍNH</p><p>• Tính chất kết hợp: (a + b) + c = a + (b + c)</p><p><strong>Ví dụ trực tiếp:</strong> (12 + 8) + 15 = 35.</p>');
    const root = page.document.createElement('div'); root.innerHTML = result.html;
    assert.equal(root.querySelector('li strong').textContent, 'Tính chất kết hợp:');
    assert.equal(root.querySelectorAll('p strong').length, 0);
    assert.equal(tools.format(result.html).html, result.html);
  } finally { page.close(); }
});

test('named rules without colons and comma separated operations are emphasized without bolding explanatory sentences', () => {
  const page = new JSDOM('<main><p>• Cộng, trừ, nhân, chia số hữu tỉ: Quy tắc phân số.</p><p>• Trường hợp c.g.c: Hai cạnh và góc xen giữa.</p><p>• Hàm số bậc nhất có dạng y = ax + b.</p><p>• Dữ liệu thống kê được thu thập qua quan sát.</p><p>• Gọi d là khoảng cách từ O đến đường thẳng a: d &lt; R.</p><p>• Trong tam giác vuông (góc nhọn α): sin α = Đối / Huyền.</p></main>');
  try {
    const root = page.window.document.querySelector('main'), text = root.textContent;
    emphasizeLessonLabels(root);
    assert.deepEqual([...root.querySelectorAll('strong')].map(x => x.textContent), ['Cộng, trừ, nhân, chia số hữu tỉ:', 'Trường hợp c.g.c:', 'Hàm số bậc nhất', 'Dữ liệu thống kê']);
    assert.equal(root.textContent, text);
    assert.equal(root.querySelectorAll('p:nth-last-child(-n+2) strong').length, 0);
  } finally { page.window.close(); }
});
