import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { parseSelfQuizFromHtml, normalizeSelfQuizDraft, buildSelfQuizQuestionsForStudent, stripHtmlToText } from '../src/utils/selfQuiz.js';
import { createQuizContentTools } from '../src/utils/quizContent.js';
import { prepareLessonReview, prepareLessonReviewContent } from '../src/utils/lessonReview.js';
import { prepareTeacherQuizDraft, selfQuizDraftToHtml } from '../src/utils/teacherQuizDraft.js';
import { formulaIssues, quizQualityIssues, aiCompletionIssue } from '../src/utils/quizQuality.js';
import { createQuizService } from '../netlify/lib/serverQuiz.mjs';
import { memoryStore } from './helpers/memoryStore.js';

const formulas = [String.raw`\(a + b = b + a\)`, String.raw`\(a + (b + c) = (a + b) + c\)`, String.raw`\(a - b = b - a\)`, String.raw`\(a + 0 = a\)`];
const sourceQuestion = (number = 1) => `Câu ${number}. Tính chất giao hoán được viết dưới dạng công thức nào?\n${formulas.map((formula, index) => `${'ABCD'[index]}. ${formula}`).join('\n')}`;
const source = `${sourceQuestion()}\nĐáp án: 1A`;
const reviewSource = () => `${[1, 2, 3, 4, 5].map(sourceQuestion).join('\n')}\n<div class="teacher-only">Đáp án: 1A 2A 3A 4A 5A</div>`;

test('screenshot regression: option letters, subtraction and brackets in TeX never split or overwrite options', () => {
  for (const input of [source, source.replace(/\n/g, ' ')]) {
    const parsed = parseSelfQuizFromHtml(input);
    assert.equal(parsed.questions.length, 1);
    assert.equal(parsed.parseIssues, undefined);
    assert.deepEqual(parsed.questions[0].options.map(option => option.text), formulas);
    assert.equal(parsed.questions[0].correctOptionId, 'a');
    const saved = JSON.parse(JSON.stringify(normalizeSelfQuizDraft(parsed)));
    assert.deepEqual(buildSelfQuizQuestionsForStudent({ ...saved, shuffleOptions: false })[0].displayOptions.map(option => option.text), formulas);
    assert.deepEqual(parseSelfQuizFromHtml(selfQuizDraftToHtml(saved)).questions[0].options.map(option => option.text), formulas);
  }
});

test('HTML import keeps comparisons, superscripts, chemical indices and multiline aligned row breaks', () => {
  const aligned = String.raw`\[\begin{aligned}
a - b &= \frac{3}{4} \\
c &= 2
\end{aligned}\]`;
  const formula = String.raw`\(a < b \text{ và } b > c\)`;
  const html = `<p>Câu 1. So sánh ${formula}</p><p>A. ${aligned}</p><p>B. H<sub>2</sub>O</p><p>C. x<sup>2</sup></p><p>D. ${String.raw`\(\infty\)`}</p><p>Đáp án: 1A</p>`;
  const page = new JSDOM('').window;
  const previous = { document: globalThis.document, window: globalThis.window };
  try {
    const tools = createQuizContentTools(page);
    for (const browser of [false, true]) {
      if (browser) Object.assign(globalThis, { document: page.document, window: page });
      const parsed = parseSelfQuizFromHtml(tools.formatAi(html));
      assert.ok(parsed.questions[0].text.includes(formula));
      assert.deepEqual(parsed.questions[0].options.map(option => option.text), [aligned, String.raw`\(H_{2}O\)`, String.raw`\(x^{2}\)`, String.raw`\(\infty\)`]);
      const normalized = normalizeSelfQuizDraft(parsed);
      assert.equal(normalized.questions[0].options[0].text, aligned);
      assert.deepEqual(quizQualityIssues(normalized), []);
    }
    assert.equal(stripHtmlToText(String.raw`\(a &lt; b\)`), String.raw`\(a < b\)`);
  } finally {
    for (const key of ['document', 'window']) {
      if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key];
    }
    page.close();
  }
});

test('five-question review is validated after parsing and survives teacher preparation', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createQuizContentTools(page);
    const prepared = prepareLessonReviewContent(reviewSource(), '5', 0, { format: tools.formatAi, split: tools.split });
    assert.equal(prepared.error, undefined);
    assert.deepEqual(prepared.parsed.questions[0].options.map(option => option.text), formulas);
    assert.deepEqual(prepareTeacherQuizDraft(prepared.quizData, prepared.content).quizData.questions[0].options.map(option => option.text), formulas);
    const broken = structuredClone(prepared.quizData);
    broken.questions[3].options[0].text = 'b =';
    broken.questions[3].options[1].text = String.raw`a\)`;
    broken.questions[3].options[2].text = '\\';
    assert.match(prepareLessonReview(broken, '5').error, /Câu 4, phương án A/);
    assert.match(prepareTeacherQuizDraft(broken, prepared.content).error, /Câu 4/);
    const duplicate = structuredClone(prepared.quizData);
    duplicate.questions[0].options[1].text = duplicate.questions[0].options[0].text;
    assert.match(prepareLessonReview(duplicate, '5').error, /A và B trùng/);
    const missingAnswerFormula = reviewSource().replace('Đáp án:', String.raw`\(\frac{1}{2} Đáp án:`);
    assert.match(prepareLessonReviewContent(missingAnswerFormula, '5', 0, { format: tools.formatAi, split: tools.split }).error, /thiếu dấu đóng/);
  } finally { page.close(); }
});

test('formula checks reject truncated TeX and accept complete formulas from all science subjects', () => {
  for (const input of [String.raw`\(x^{2}`, String.raw`a\)`, String.raw`\(\frac{1}{2\)`, String.raw`\(\frac{1}\)`, String.raw`\[\begin{aligned}x=1\]`, 'b =', '\\']) {
    assert.ok(formulaIssues(input).length, input);
  }
  for (const input of [...formulas, String.raw`\(F = m a\)`, String.raw`\(2\mathrm{H}_{2} + \mathrm{O}_{2} \rightarrow 2\mathrm{H}_{2}\mathrm{O}\)`, 'H_{2}O', String.raw`\(\frac{AA + Aa}{aa}\)`, '∞', 'Đúng', String.raw`\(\{1, 2\}\)`, String.raw`\(\mathrm{H}^+\)`, String.raw`\(Cl^-\)`, String.raw`\(+\)`]) {
    assert.deepEqual(formulaIssues(input), [], input);
  }
  const duplicateLabel = parseSelfQuizFromHtml(source.replace('B. ', 'A. '));
  assert.match(duplicateLabel.parseIssues[0], /phương án A bị lặp/);
  const incompleteQuestion = parseSelfQuizFromHtml(`${sourceQuestion()}\nCâu 2. Mất các phương án\nĐáp án: 1A 2B`);
  assert.match(incompleteQuestion.parseIssues[0], /Câu 2 chưa đủ/);
  const emptyStem = parseSelfQuizFromHtml(source.replace('Tính chất giao hoán được viết dưới dạng công thức nào?', ''));
  assert.equal(emptyStem.questions.length, 0);
  assert.match(emptyStem.parseIssues[0], /Câu 1 chưa đủ/);
  assert.deepEqual(quizQualityIssues({ questions: [{ text: String.raw`Tính \(2 + 3 =\)`, options: [{ id: 'a', text: '5' }] }] }), []);
});

test('partial AI output is rejected even when there is nonempty text', () => {
  for (const wrapper of [value => value, value => ({ result: value }), value => ({ data: value }), value => ({ response: value })]) {
    assert.match(aiCompletionIssue(wrapper({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: source }] } }] })), /chưa hoàn tất/);
    assert.equal(aiCompletionIssue(wrapper({ candidates: [{ finishReason: 'STOP' }] })), '');
  }
});

test('server rejects broken quiz publishing atomically and preserves formulas in actual student attempts', async () => {
  const root = 'artifacts/formula-test/public/data', store = memoryStore();
  const scope = { schoolYear: '2026-2027', schoolCode: 'NAN', grade: '6', subject: 'Toán', lesson: '1' };
  const teacher = { uid: 'teacher', role: 'teacher', schoolCode: 'NAN', grades: ['6'], subjects: ['Toán'] };
  const student = { uid: 'student', role: 'student', studentId: 'student', accessCode: 'HS1', ...scope };
  store.put(`${root}/settings/global`, { schoolYear: scope.schoolYear });
  store.put(`${root}/students/student`, { ...student, className: '6A', status: 'active' });
  let sequence = 0;
  const service = createQuizService({ store, appId: 'formula-test', kind: 'material', now: () => 1000, uuid: () => `formula-${++sequence}` });
  const quiz = { ...scope, title: 'Ôn tập công thức', content: '', deliveryMode: 'auto', isPublished: true, quizData: normalizeSelfQuizDraft(parseSelfQuizFromHtml(source)) };
  const broken = structuredClone(quiz);
  broken.quizData.questions[0].options[0].text = 'b =';
  await assert.rejects(service.publish(teacher, { quizId: 'broken', expectedVersion: null, quiz: broken }), /Câu 1, phương án A/);
  assert.equal((await store.doc(`${root}/materials/broken`).get()).exists, false);
  await service.publish(teacher, { quizId: 'valid', expectedVersion: null, quiz });
  const attempt = await service.start(student, { quizId: 'valid' });
  assert.deepEqual(attempt.quizData.questions[0].options.map(option => option.text).sort(), [...formulas].sort());
  assert.equal(JSON.stringify(attempt).includes('correctOptionId'), false);
  const path = 'artifacts/formula-test/server_quizzes/material-valid';
  const old = (await store.doc(path).get()).data();
  old.quizData.questions[0].options[0].text = 'b =';
  store.put(path, old);
  await assert.rejects(service.start(student, { quizId: 'valid' }), /Báo giáo viên kiểm tra/);
});
