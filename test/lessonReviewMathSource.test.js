import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { lessonReviewFieldSource, normalizeLessonReviewField } from '../src/utils/lessonReviewMathSource.js';
import { editableBatchLessonReview, lessonReviewBatchPayload, prepareBatchLessonReview } from '../src/utils/lessonReviewBatch.js';
import { formulaIssues } from '../src/utils/quizQuality.js';

const fixture = week => readFile(new URL(`./fixtures/review-week-${week}.json`, import.meta.url), 'utf8');
const text = value => ({ kind: 'text', value });
const math = value => ({ kind: 'math', value });

test('set brace syntax is repaired without changing members or introducing positioning commands', () => {
  for (const input of [String.raw`\(A=\left{0;2;4;6\right}\)`, [math('A=[BS]left{0;2;4;6[BS]right}')]]) {
    assert.equal(normalizeLessonReviewField(input).text, String.raw`\(A=\left\{0;2;4;6\right\}\)`);
  }
  assert.equal(normalizeLessonReviewField([math('[BS]left[BS]{7;8;9;10[BS]right[BS]}')]).text,
    String.raw`\(\left\{7;8;9;10\right\}\)`);
});

test('math bodies receive delimiters from code, including coordinates, fractions, systems and science formulas', () => {
  const cases = [
    [[text('Nghiệm là '), math('(3;2)'), text('.')], String.raw`Nghiệm là \((3;2)\).`],
    [[math('[BS]frac{1}{2}')], String.raw`\(\frac{1}{2}\)`],
    [[math('[BS]begin{cases}x+y=3[BS][BS]2x-y=0[BS]end{cases}')], String.raw`\(\begin{cases}x+y=3\\2x-y=0\end{cases}\)`],
    [[math('[BS]mathrm{H}_{2}[BS]mathrm{O}')], String.raw`\(\mathrm{H}_{2}\mathrm{O}\)`],
    [[text('Tốc độ '), math('v=[BS]frac{s}{t}'), text(' tính bằng '), math('[BS]mathrm{m/s}'), text('.')], String.raw`Tốc độ \(v=\frac{s}{t}\) tính bằng \(\mathrm{m/s}\).`]
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeLessonReviewField(input).text, expected);
    assert.deepEqual(formulaIssues(expected), []);
  }
  assert.throws(() => lessonReviewFieldSource([{ kind: 'html', value: 'bad' }]));
  assert.throws(() => lessonReviewFieldSource([]));
  assert.ok(formulaIssues(normalizeLessonReviewField([math('[BS]frac{1}{')]).text).length);
});

test('week 10 screenshot is recovered without changing numbers, operators or answer keys; ambiguous week 9 remains blocked', async () => {
  const page = new JSDOM('').window;
  try {
    const original = await fixture(10);
    const data = JSON.parse(original);
    const prepared = prepareBatchLessonReview(page, original, '5', 0);
    assert.equal(prepared.quizData.questions.length, 5);
    assert.deepEqual(prepared.quizData.questions.map(question => question.correctOptionId), data.questions.map(question => question.answer));
    assert.ok(prepared.content.includes(String.raw`Cạnh huyền \(BC = 10\) cm, suy ra đường cao \(AH = \frac{6 \cdot 8}{10} = 4{,}8\) cm.`));
    assert.ok(prepared.warnings.some(warning => /Lời giải câu 4/.test(warning)));
    const ambiguous = await fixture(9);
    assert.throws(() => prepareBatchLessonReview(page, ambiguous, '5', 0), /Câu 2/);
    for (const broken of [String.raw`\(\frac{1}{`, '\\(x+\\', '\\(\\begin{cases}x=1\\']) {
      const result = normalizeLessonReviewField(broken);
      assert.ok(formulaIssues(result.text).length, 'missing operands or environment data cannot be invented');
    }
  } finally { page.close(); }
});

test('actual batch preparation and teacher editor support the segmented response schema', async () => {
  const page = new JSDOM('').window;
  try {
    const data = JSON.parse(await fixture(10));
    for (const question of data.questions) {
      question.text = [text('Cho biểu thức '), math('x^{2}'), text('. Chọn giá trị phù hợp.')];
      question.options = Object.fromEntries(['a', 'b', 'c', 'd'].map((id, index) => [id, [math(String(index + 1))]]));
      question.explanation = [text('Thay vào biểu thức được '), math('x^{2}=1'), text('.')];
    }
    const prepared = prepareBatchLessonReview(page, JSON.stringify(data), '5', 0);
    assert.equal(prepared.quizData.questions[0].text, String.raw`Cho biểu thức \(x^{2}\). Chọn giá trị phù hợp.`);
    assert.equal(editableBatchLessonReview(JSON.stringify(data)).questions[0].options.a, String.raw`\(1\)`);
    const payload = lessonReviewBatchPayload(page, { week: 9, html: '<p>Ôn tập.</p>' }, { grade: '9', subject: 'Toán' }, '5', 0);
    assert.equal(payload.generationConfig.responseSchema.properties.questions.items.properties.text.type, 'ARRAY');
    assert.match(payload.systemInstruction.parts[0].text, /KHÔNG|Không xuất dấu bao/);
  } finally { page.close(); }
});
