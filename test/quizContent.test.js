import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createQuizContentTools, normalizeMathText } from '../src/utils/quizContent.js';
import { studentHtml } from '../netlify/lib/studentHtml.mjs';

const fixture = callback => {
  const { window } = new JSDOM('');
  try { return callback(createQuizContentTools(window), window.document); }
  finally { window.close(); }
};

test('screenshot answers recover fractions and exponents without including score notes in math', () => {
  const lines = [
    ['(5x^2y) · (2xy^2) = (5 · 2) · (x^2 · x) · (y · y^2) (0,6 điểm)', String.raw`\((5x^2y) · (2xy^2) = (5 · 2) · (x^2 · x) · (y · y^2)\) (0,6 điểm)`],
    ['(frac{3}{4}xy) · (8x^3y^2) = (frac{3}{4} · 8) · (x · x^3) · (y · y^2)', String.raw`\((\frac{3}{4}xy) · (8x^3y^2) = (\frac{3}{4} · 8) · (x · x^3) · (y · y^2)\)`],
    ['= 10x^3y^3 (0,6 điểm)', String.raw`\(= 10x^3y^3\) (0,6 điểm)`],
    ['c) (1,5xy^2z^3) · (2x^3y^2z) = 3x^4y^4z^4 (0,6 điểm)', String.raw`c) \((1,5xy^2z^3) · (2x^3y^2z) = 3x^4y^4z^4\) (0,6 điểm)`]
  ];
  for (const [source, expected] of lines) {
    assert.equal(normalizeMathText(source), expected);
    assert.equal(normalizeMathText(expected), expected, 'reopening is idempotent');
  }
});

test('AI to editor to saved quiz keeps TeX commands, comparisons and aligned row breaks', () => fixture((tools, document) => {
  const formula = String.raw`\[\begin{aligned}
    \frac{\sqrt{x^{2}+1}}{\frac{3}{4}} &= y \\
    x &< y \quad \text{với } x \in \mathbb{R}
  \end{aligned}\]`;
  const answer = tools.formatAi(`**ĐÁP ÁN - BIỂU ĐIỂM**\n<div class="teacher-only">${formula}\n(1 điểm)</div>`, { answerOnly: true });
  const node = document.createElement('div'); node.innerHTML = answer;
  assert.ok(node.textContent.includes(formula));
  assert.equal(node.querySelectorAll('.teacher-only').length, 0);
  assert.equal(node.querySelector('strong').textContent, 'ĐÁP ÁN - BIỂU ĐIỂM');
  const saved = tools.compose('<p>Đề: 5x<sup>2</sup>y</p>', answer);
  const split = tools.split(saved);
  assert.equal(tools.compose(split.question, split.answer), saved);
  node.innerHTML = saved;
  assert.equal(node.querySelectorAll('.teacher-only').length, 1);
  assert.ok(node.textContent.includes(formula));
  assert.equal(studentHtml(saved).includes('aligned'), false);
  assert.ok(studentHtml(saved).includes('5x<sup>2</sup>y'));
}));

test('legacy escaped teacher wrappers are recovered, unnested and excluded from student projection', () => fixture((tools, document) => {
  const legacy = '<p>ĐỀ</p><div class="teacher-only">&lt;div class="teacher-only"&gt;<br>ĐÁP ÁN: frac{3}{4}x^2<br>&lt;/div&gt;</div>';
  const normalized = tools.normalizeHtml(legacy);
  const root = document.createElement('div'); root.innerHTML = normalized;
  assert.equal(root.querySelectorAll('.teacher-only').length, 1);
  assert.equal(root.textContent.includes('<div'), false);
  assert.ok(root.textContent.includes(String.raw`\frac{3}{4}x^2`));
  assert.equal(tools.normalizeHtml(normalized), normalized);
  assert.equal(studentHtml(normalized), '<p>ĐỀ</p>');
  const completeAi = tools.formatAi('<p>ĐỀ</p>\n<div class="teacher-only">ĐÁP ÁN: 6x^{4}y^{3}</div>');
  assert.equal(studentHtml(completeAi).includes('ĐÁP ÁN'), false);
  assert.equal(tools.split(completeAi).question.includes('6x'), false);
}));

test('math repair preserves dates, prose, code examples, existing superscripts, attributes and MathML', () => fixture((tools, document) => {
  const code = '<pre><code>&lt;div class="teacher-only"&gt;x^2&lt;/div&gt;</code></pre>';
  const source = '<p>Ngày 16/10/2026, bài 1.24, 3/4 số học sinh (1,2 điểm).</p>'
    + '<p>5x<sup>2</sup>y; H<sub>2</sub>O</p><p data-id="x^2">Xem ví dụ</p>' + code
    + '<math><msup><mi>x</mi><mn>2</mn></msup></math>';
  const result = tools.normalizeHtml(source), root = document.createElement('div'); root.innerHTML = result;
  assert.equal(result, source);
  assert.equal(root.querySelectorAll('.teacher-only').length, 0);
  assert.equal(root.querySelector('pre').textContent, '<div class="teacher-only">x^2</div>');
  assert.equal(normalizeMathText(String.raw`C:\temp\file và email a_b@example.com`), String.raw`C:\temp\file và email a_b@example.com`);
  assert.equal(normalizeMathText('Tên trường: student_id; release_xx.'), 'Tên trường: student_id; release_xx.');
  assert.equal(normalizeMathText('Biểu thức x^2 (với x thực)'), 'Biểu thức x^2 (với x thực)', 'ambiguous legacy prose must not create unbalanced TeX');
}));

test('dollar math and doubled delimiters normalize while already valid TeX stays unchanged', () => {
  assert.equal(normalizeMathText('$x^{2}$ và $$\\frac{3}{4}$$'), String.raw`\(x^{2}\) và \[\frac{3}{4}\]`);
  assert.equal(normalizeMathText(String.raw`\\(x^{2}\\)`), String.raw`\(x^{2}\)`);
  const valid = String.raw`\(\overline{AB} \notin \mathbb{N}\) và \[\frac{1}{2}\]`;
  assert.equal(normalizeMathText(valid), valid);
});

test('AI formatting cannot activate HTML hidden in TeX, event handlers or escaped markup', () => fixture((tools, document) => {
  const html = tools.formatAi(String.raw`<div class="teacher-only" onclick="alert(1)">\(x < y\)</div>
<script>alert(2)</script><span onmouseover="alert(3)">Điểm</span>
\(\text{<img src=x onerror=alert(4)>}\)`);
  const root = document.createElement('div'); root.innerHTML = html;
  assert.equal(root.querySelectorAll('script, img, [onclick], [onmouseover], [onerror]').length, 0);
  assert.ok(root.textContent.includes(String.raw`\(x < y\)`));
  assert.ok(root.textContent.includes('<img src=x onerror=alert(4)>'));
  const normalized = tools.normalizeHtml('<div class="teacher-only">&lt;div class="teacher-only"&gt;&lt;img src=x onerror=alert(1)&gt;&lt;/div&gt;</div>');
  root.innerHTML = normalized;
  assert.equal(root.querySelectorAll('img, [onerror]').length, 0);
}));

test('AI receives the actual superscript/subscript meaning from pasted HTML questions', () => fixture(tools => {
  const question = '<p>Nhân hai đơn thức:</p><p>a) 5x<sup>2</sup>y và 2xy<sup>2</sup>;</p><p>H<sub>2</sub>O</p>';
  const prompt = tools.promptText(question);
  assert.ok(prompt.includes('5x^{2}y và 2xy^{2}'));
  assert.ok(prompt.includes('H_{2}O'));
  assert.equal(prompt.includes('5x2'), false);
  assert.ok(prompt.includes('\n'));
}));

test('plain clipboard paste keeps multiline TeX in one text node and treats HTML as text', () => fixture((tools, document) => {
  const math = String.raw`\[\begin{aligned}
  x^{2} &= \frac{3}{4} \\
  y &= 2
  \end{aligned}\]`;
  const html = tools.formatPlainText(`## Lời giải\n${math}\n<p onclick="alert(1)">Ví dụ HTML</p>`);
  const root = document.createElement('div'); root.innerHTML = html;
  assert.equal(root.querySelector('strong').textContent, 'Lời giải');
  assert.equal(root.querySelectorAll('p, [onclick]').length, 0);
  assert.ok([...root.childNodes].some(node => node.nodeType === 3 && node.nodeValue.includes(math)));
  assert.ok(root.textContent.includes('<p onclick="alert(1)">Ví dụ HTML</p>'));
  assert.equal(tools.normalizeHtml(html), html);
}));

test('nested escaped wrappers keep the entire answer private, including content after inner divs', () => fixture((tools, document) => {
  const html = '<p>Đề</p>&lt;div class="teacher-only"&gt;SECRET_A'
    + '&lt;div class="teacher-only"&gt;SECRET_B&lt;/div&gt;'
    + '&lt;div class="example" onclick="alert(1)"&gt;SECRET_C&lt;/div&gt;'
    + 'SECRET_D&lt;/div&gt;<p>Kết thúc đề</p>';
  const normalized = tools.normalizeHtml(html), root = document.createElement('div'); root.innerHTML = normalized;
  assert.equal(root.querySelectorAll('.teacher-only').length, 1);
  assert.equal(root.querySelectorAll('.example, [onclick]').length, 0);
  assert.ok(root.querySelector('.teacher-only').textContent.includes('SECRET_D'));
  assert.equal(studentHtml(normalized), '<p>Đề</p><p>Kết thúc đề</p>');
}));
