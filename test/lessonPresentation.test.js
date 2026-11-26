import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createLessonPresentationTools, lessonRevisionPayload, parseLessonRevision } from '../src/utils/lessonPresentation.js';
import { studentHtml } from '../netlify/lib/studentHtml.mjs';

const fixture = callback => {
  const page = new JSDOM('').window;
  try { callback(createLessonPresentationTools(page), page.document); }
  finally { page.close(); }
};
const source = String.raw`<div>TUẦN 2: THỨ TỰ &amp; PHÉP CỘNG, TRỪ SỐ TỰ NHIÊN</div><div><br></div><div>1. Thứ tự trong tập hợp số tự nhiên</div><div>- Tính chất: \(a + b = b + a\)</div><div>- Phép trừ: a - b = c</div><div>2. Lời giải chi tiết</div><div>Bài 1:</div><div>34 + 57 + 66 = (34 + 66) + 57</div><div>= ((34 + 66) regrouping</div><div>= 100 + 57</div><div>= 157</div>`;

test('pasted screenshot becomes headings, grouped bullets and readable labels without silently correcting math', () => fixture((tools, document) => {
  const result = tools.format(source), root = document.createElement('div'); root.innerHTML = result.html;
  assert.equal(root.querySelector('h2').textContent, 'TUẦN 2: THỨ TỰ & PHÉP CỘNG, TRỪ SỐ TỰ NHIÊN');
  assert.equal(root.querySelectorAll('h3').length, 2);
  assert.equal(root.querySelectorAll('ul > li').length, 2);
  assert.equal(root.querySelector('li strong').textContent, 'Tính chất:');
  assert.ok(root.textContent.includes(String.raw`\(a + b = b + a\)`));
  assert.ok(root.textContent.includes('= ((34 + 66)'));
  assert.equal(root.textContent.includes('regrouping'), false);
  assert.deepEqual(result.cleanups, [{ before: '= ((34 + 66) regrouping', after: '= ((34 + 66)' }]);
  assert.ok(result.warnings.some(warning => warning.includes('ngoặc không khớp')));
  assert.equal(tools.format(result.html).html, result.html);
  const algebra = tools.format('<div>- a + b = c</div><div>- x</div>');
  root.innerHTML = algebra.html;
  assert.equal(root.querySelector('li'), null, 'a leading algebraic minus is not a bullet marker');
  assert.ok(root.textContent.includes('- a + b = c'));
}));

test('copy cleanup only removes the stray arithmetic annotation, preserving English lessons, prose, protected content and TeX', () => fixture((tools, document) => {
  const tex = String.raw`\(34 + 66 = 100\quad\text{regrouping}\)`;
  const html = `<p>Regrouping means making groups.</p><p>Example 34 + 66 regrouping</p><pre>= 34 + 66 regrouping</pre><p>${tex}</p><p>= 34 + 66 regrouping</p>`;
  const result = tools.format(html), root = document.createElement('div'); root.innerHTML = result.html;
  assert.equal(result.cleanups.length, 1);
  assert.ok(root.textContent.includes('Regrouping means making groups.'));
  assert.ok(root.textContent.includes('Example 34 + 66 regrouping'));
  assert.equal(root.querySelector('pre').textContent, '= 34 + 66 regrouping');
  assert.ok(root.textContent.includes(tex));
  assert.equal(root.lastElementChild.lastElementChild.textContent, '= 34 + 66');
  const english = tools.format(html, { subject: 'Tiếng Anh' });
  assert.equal(english.cleanups.length, 0);
  assert.ok(english.html.includes('= 34 + 66 regrouping'));
}));

test('formatting preserves images, tables, inline emphasis, private blocks and aligned math byte for byte', () => fixture((tools, document) => {
  const aligned = String.raw`\[\begin{aligned}
  x &= \frac{3}{4} \\
  y &= 2
\end{aligned}\]`;
  const html = `<p>CHỦ ĐỀ: Phân số</p><p><b>Ví dụ</b> ${aligned}</p><img src="https://example.com/a.png" alt="Hình mẫu" width="600"><table><tbody><tr><td>3</td><td>4</td></tr></tbody></table><div class="teacher-only"><p>SECRET_ANSWER</p></div>`;
  const result = tools.format(html), root = document.createElement('div'); root.innerHTML = result.html;
  assert.ok(root.textContent.includes(aligned));
  assert.equal(root.querySelector('img').getAttribute('width'), '600');
  assert.equal(root.querySelector('table').textContent, '34');
  assert.equal(root.querySelector('b').textContent, 'Ví dụ');
  assert.equal(root.querySelectorAll('.teacher-only').length, 1);
  assert.equal(studentHtml(result.html).includes('SECRET_ANSWER'), false);
  assert.equal(tools.blocks(result.html).some(block => block.text.includes('SECRET_ANSWER')), false);
}));

test('AI corrections are exact text patches, escaped as text, and cannot rewrite attachments or mismatched sources', () => fixture((tools, document) => {
  const formatted = tools.format(source).html;
  const block = tools.blocks(formatted).find(block => block.text.includes('((34'));
  const revised = tools.applyCorrections(formatted, { changes: [{ id: block.id, before: block.text, after: '', reason: 'Bỏ dòng lỗi sao chép; các bước đúng đã có ngay phía dưới.' }], warnings: ['Giáo viên đối chiếu bài gốc.'] });
  assert.equal(revised.changes[0].kind, 'Công thức / dữ kiện');
  const guarded = tools.applyCorrections(formatted, { changes: [{ id: block.id, before: block.text, after: '= 100 + 57' }], warnings: [] }, { includeMath: false });
  assert.equal(guarded.changes[0].selected, false);
  assert.ok(guarded.html.includes('= ((34 + 66)'), 'unselected mathematical edits preserve the formula after independent copy cleanup');
  assert.equal(guarded.html.includes('regrouping'), false, 'copy cleanup does not depend on selecting a mathematical edit');
  assert.equal(guarded.changes[0].after, '', 'a proposed step already present on the next line becomes an explicit removal suggestion');
  const selected = tools.applyCorrections(formatted, { changes: [{ id: block.id, before: block.text, after: '= 100 + 57' }], warnings: [] }, { selectedIds: [block.id] });
  const selectedRoot = document.createElement('div'); selectedRoot.innerHTML = selected.html;
  assert.equal([...selectedRoot.querySelectorAll('p')].filter(node => node.textContent.trim() === '= 100 + 57').length, 1);
  assert.equal(selectedRoot.textContent.includes('((34'), false);
  assert.ok(selectedRoot.textContent.includes('34 + 57 + 66 = (34 + 66) + 57'));
  assert.ok(selectedRoot.textContent.includes('= 157'));
  assert.equal(revised.html.includes('regrouping'), false);
  assert.ok(revised.html.includes('= 100 + 57'));
  assert.throws(() => tools.applyCorrections(formatted, { changes: [{ id: block.id, before: 'Không khớp', after: '123' }], warnings: [] }), /không khớp/);
  assert.throws(() => tools.applyCorrections(formatted, { changes: [{ id: 'text-999', before: '', after: '123' }], warnings: [] }), /không khớp/);
  const prose = tools.blocks(formatted)[0];
  const malicious = tools.applyCorrections(formatted, { changes: [{ id: prose.id, before: prose.text, after: '<img src=x onerror=alert(1)>' }], warnings: [] });
  const root = document.createElement('div'); root.innerHTML = malicious.html;
  assert.equal(root.querySelector('img'), null);
  assert.ok(root.textContent.includes('<img src=x onerror=alert(1)>'));
  const damaged = tools.format('<p>Kết (a - b) &lt;- c = a + (b + c)).</p>').html;
  const damagedBlock = tools.blocks(damaged)[0];
  const invented = tools.applyCorrections(damaged, { changes: [{ id: damagedBlock.id, before: damagedBlock.text, after: 'Cộng với số 0: a + 0 = 0 + a = a.' }], warnings: [] });
  assert.equal(invented.changes.length, 0, 'an unrelated identity cannot replace an ambiguous damaged formula');
  assert.ok(invented.html.includes('Kết (a - b)'));
  assert.ok(invented.warnings.some(warning => warning.includes('thay đổi các biến')));
}));

test('AI request includes spelling and subject checks, rejects oversized sources, and parses fenced JSON', () => {
  const payload = lessonRevisionPayload([{ id: 'text-0', text: 'Tín chất' }], { subject: 'Toán', grade: '6' });
  assert.match(payload.systemInstruction.parts[0].text, /chính tả tiếng Việt/);
  assert.match(payload.systemInstruction.parts[0].text, /không đoán/);
  assert.equal(payload.generationConfig.responseMimeType, 'application/json');
  const custom=lessonRevisionPayload([{id:'text-0',text:'Tín chất'}],{instruction:'  Chú ý điều kiện áp dụng.  '});
  assert.equal(JSON.parse(custom.contents[0].parts[0].text).teacherRequest,'Chú ý điều kiện áp dụng.');
  assert.throws(()=>lessonRevisionPayload([],{instruction:'x'.repeat(3001)}),/3.000/);
  assert.throws(() => lessonRevisionPayload([{ id: 'text-0', text: 'x'.repeat(50000) }]), /quá dài/);
  assert.deepEqual(parseLessonRevision('```json\n{"changes":[],"warnings":[]}\n```'), { changes: [], warnings: [] });
});
