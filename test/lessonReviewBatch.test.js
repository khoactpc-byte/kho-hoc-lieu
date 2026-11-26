import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { batchLessonReviewDraft, editableBatchLessonReview, existingLessonReview, lessonReviewBatchId, lessonReviewBatchPayload, lessonReviewSourceHash, planLessonReviewBatch, prepareBatchLessonReview } from '../src/utils/lessonReviewBatch.js';
import { createQuizService } from '../netlify/lib/serverQuiz.mjs';
import { memoryStore } from './helpers/memoryStore.js';
import { prepareLessonReviewContent } from '../src/utils/lessonReview.js';

const context = { authorId: 'teacher', schoolCode: 'NAN', grade: '7', subject: 'Toán', schoolYear: '2026-2027' };
const teacher = { uid: 'teacher', role: 'teacher', schoolCode: 'NAN', grades: ['7'], subjects: ['Toán'] };
const note = week => ({ ...context, id: `g7_Toán_l${week}`, lesson: String(week), content: `<h2>Tuần ${week}</h2><p>Nội dung bài học số ${week}.</p>` });
const questions = count => ({ questions: Array.from({ length: count }, (_, index) => ({ id: `q${index + 1}`, text: `Tính ${index + 1}+1?`, options: ['a', 'b', 'c', 'd'].map((id, offset) => ({ id, text: String(index + 2 + offset) })), correctOptionId: 'a', points: 2 })) });
const aiHtml = () => Array.from({ length: 5 }, (_, i) => `<p>Câu ${i + 1}. Tính ${i + 1}+1?</p><p>A. ${i + 2}<br>B. ${i + 3}<br>C. ${i + 4}<br>D. ${i + 5}</p>`).join('') + '<div class="teacher-only"><p>Câu 1: A; Câu 2: A; Câu 3: A; Câu 4: A; Câu 5: A.</p></div>';
const aiData = () => ({ complete: true, warnings: [], essays: [], questions: Array.from({ length: 5 }, (_, i) => ({ text: `Tính ${i + 1}+1?`, options: { a: String(i + 2), b: String(i + 3), c: String(i + 4), d: String(i + 5) }, answer: 'a', explanation: `${i + 1}+1=${i + 2}.` })) });

test('batch selects only weeks with lessons and missing reviews in the current campus, subject, grade and year', () => {
  const notes = [1, 2, 3, 4, 5].map(note);
  notes.push({ ...note(6), schoolCode: 'THD', id: 'THD_g7_Toán_l6' });
  const reviews = [
    { ...context, lesson: '1', type: 'quick_quiz', id: 'keep', hasContent: true, isPublished: false },
    { ...context, lesson: '2', type: 'quick_quiz', id: 'cleared', cleared: true, hasContent: false },
    { ...context, lesson: '3', type: 'quick_quiz', id: 'old-year', schoolYear: '2025-2026' },
    { ...context, lesson: '4', type: 'quick_quiz', id: 'other-school', schoolCode: 'THD' },
    { ...context, lesson: '5', type: 'pdf', id: 'attachment' }
  ];
  const plan = planLessonReviewBatch(notes, reviews, context);
  assert.equal(plan.length, 35);
  assert.equal(plan[0].status, 'existing', 'unpublished existing reviews are preserved too');
  assert.deepEqual(plan.filter(row => row.selected).map(row => row.week), [2, 3, 4, 5]);
  assert.equal(plan[5].status, 'empty');
  assert.equal(existingLessonReview(reviews, context, 1).id, 'keep');
});

test('stable ids and source hashes support repeat-safe requests without mixing years or schools', async () => {
  const id = await lessonReviewBatchId(context, 1);
  assert.equal(id, await lessonReviewBatchId(context, '1'));
  assert.notEqual(id, await lessonReviewBatchId({ ...context, schoolCode: 'THD' }, 1));
  assert.notEqual(id, await lessonReviewBatchId({ ...context, schoolYear: '2025-2026' }, 1));
  assert.notEqual(await lessonReviewSourceHash('original'), await lessonReviewSourceHash('new'));
});

test('batch prompt uses the individual lesson and validation refuses incomplete output, damaged formulas and incorrect counts', () => {
  const page = new JSDOM('').window;
  try {
    const payload = lessonReviewBatchPayload(page, { week: 2, html: String.raw`<p>Bài về \(\frac{1}{2}\).</p><img src="data:image/jpeg;base64,AA==">` }, context, '5', 0);
    assert.match(payload.contents[0].parts[0].text, /TUẦN 2/);
    assert.match(payload.contents[0].parts[0].text, /đúng 5 câu/);
    assert.ok(payload.contents[0].parts[0].text.includes(String.raw`\frac{1}{2}`));
    assert.equal(payload.contents[0].parts.length, 2);
    assert.ok(payload.generationConfig.responseSchema.properties.questions);
    assert.equal(payload.generationConfig.responseSchema.properties.html, undefined);
    assert.ok(payload.systemInstruction.parts[0].text.includes('[BS]frac'));
    const result = prepareBatchLessonReview(page, JSON.stringify(aiData()), '5', 0);
    assert.equal(result.quizData.questions.length, 5);
    assert.equal(result.quizData.questions.reduce((sum, question) => sum + question.points, 0), 10);
    assert.ok(result.content.includes('teacher-only'));
    assert.throws(() => prepareBatchLessonReview(page, '{"html":', '5', 0), /bị cắt/);
    assert.throws(() => prepareBatchLessonReview(page, JSON.stringify({ ...aiData(), complete: false, warnings: ['Thiếu dữ kiện.'] }), '5', 0), /Thiếu dữ kiện/);
    assert.throws(() => prepareBatchLessonReview(page, JSON.stringify(aiData()), '10', 0), /Tách được 5 câu/);
    const broken = aiData(); broken.questions[0].text = String.raw`Tính \(\frac{1}{2}`;
    assert.throws(() => prepareBatchLessonReview(page, JSON.stringify(broken), '5', 0), /thiếu dấu đóng/);
    const missing = aiData(); delete missing.questions[0].options.d;
    assert.throws(() => prepareBatchLessonReview(page, JSON.stringify(missing), '5', 0), /thiếu bốn phương án/);
    const wrongKey = aiData(); wrongKey.questions[0].answer = 'e';
    assert.throws(() => prepareBatchLessonReview(page, JSON.stringify(wrongKey), '5', 0), /đáp án đúng/);
    const duplicate = aiData(); duplicate.questions[0].options.b = duplicate.questions[0].options.a;
    assert.throws(() => prepareBatchLessonReview(page, JSON.stringify(duplicate), '5', 0), /trùng nội dung/);
    const brokenExplanation = aiData(); brokenExplanation.questions[0].explanation = String.raw`\(\sqrt{9\)`;
    assert.throws(() => prepareBatchLessonReview(page, JSON.stringify(brokenExplanation), '5', 0), /ngoặc nhọn/);
    const transport = aiData();
    transport.questions[0].text = 'Giải hệ [BS]([BS]begin{cases}x+y=3[BS][BS]2x-y=0[BS]end{cases}[BS]).';
    transport.questions[0].options.a = '[BS]([BS]frac{1}{2}[BS])';
    const decoded = prepareBatchLessonReview(page, JSON.stringify(transport), '5', 0);
    assert.equal(decoded.quizData.questions[0].text, String.raw`Giải hệ \(\begin{cases}x+y=3\\2x-y=0\end{cases}\).`);
    assert.equal(decoded.quizData.questions[0].options[0].text, String.raw`\(\frac{1}{2}\)`);
    assert.ok(!decoded.content.includes('[BS]'));
    assert.equal(editableBatchLessonReview(JSON.stringify(transport)).questions[0].text, decoded.quizData.questions[0].text, 'the teacher editor displays TeX source instead of transport encoding');
    for (const damaged of [JSON.parse('"\\begin{cases}x+y=3"'), JSON.parse('"\\frac{1}{2}"'), JSON.parse('"\\text{cm}"'), JSON.parse('"\\right)"'), JSON.parse('"\\nu"')]) {
      const badEncoding = aiData(); badEncoding.questions[0].text = `Tính ${damaged}.`;
      assert.throws(() => prepareBatchLessonReview(page, JSON.stringify(badEncoding), '5', 0), /escape JSON/);
    }
  } finally { page.close(); }
});

test('structured math questions preserve numeric options, decimals, systems, references and private solutions without regex splitting', () => {
  const page = new JSDOM('').window;
  try {
    // The former HTML parser mistakes a numeric option with punctuation for a new question.
    const old = prepareLessonReviewContent(aiHtml().replace('A. 2<br>', 'A. 2.<br>'), '5', 0);
    assert.ok(old.error);
    const data = aiData();
    data.questions[0] = { text: String.raw`Cho hệ \(\begin{cases}x+y=3\\2x-y=0\end{cases}\). Tính x.`, options: { a: '1.', b: '2.', c: '3.', d: '0.' }, answer: 'a', explanation: String.raw`Cộng hai phương trình: \(3x=3\), nên \(x=1\).` };
    data.questions[1].text = 'Giá trị 0.5 nhân 2 là bao nhiêu?';
    data.questions[1].options = { a: '1.', b: '0.25.', c: '2.', d: '0.' };
    data.questions[2].text = 'Xét các bước: 1. Cộng hai vế.\n2. Chia cho 2. Từ Câu 1: hãy chọn kết quả.';
    data.questions[3].text = String.raw`So sánh \(a<b\) và \(b<c\).`;
    data.questions[4].text = '<img src=x onerror=alert(1)> chỉ là văn bản.';
    data.essays = [{ text: String.raw`Giải \(x-0{,}5=2\).`, answer: String.raw`\(x=2+0{,}5=2{,}5\).` }];
    const result = prepareBatchLessonReview(page, JSON.stringify(data), '5', 1);
    assert.equal(result.quizData.questions.length, 5);
    assert.equal(result.quizData.questions[0].text, data.questions[0].text);
    assert.equal(result.quizData.questions[0].options[0].text, '1.');
    assert.equal(result.quizData.questions[2].text, data.questions[2].text);
    assert.equal(result.quizData.questions[3].text, data.questions[3].text);
    assert.equal(result.quizData.essayQuestions[0].text, data.essays[0].text);
    const root = page.document.createElement('div'); root.innerHTML = result.content;
    assert.equal(root.querySelector('img'), null, 'fields are escaped as text, never trusted HTML');
    const privateAnswers = root.querySelector('.teacher-only');
    assert.ok(privateAnswers.textContent.includes(data.essays[0].answer));
    assert.ok(privateAnswers.textContent.includes(data.questions[0].explanation));
    privateAnswers.remove();
    assert.ok(!root.textContent.includes(data.essays[0].answer));
    assert.ok(!root.textContent.includes(data.questions[0].explanation));
    const restored = batchLessonReviewDraft(page, { sourceContent: result.content, quizData: result.quizData });
    assert.equal(restored.questions[0].explanation, data.questions[0].explanation);
    assert.equal(restored.essays[0].answer, data.essays[0].answer);
    assert.equal(prepareBatchLessonReview(page, JSON.stringify(restored), '5', 1).quizData.questions.length, 5);
  } finally { page.close(); }
});

test('server transaction creates only one missing review under concurrent batches and rejects changed lesson sources', async () => {
  const store = memoryStore(), root = 'artifacts/test/public/data';
  store.put(`${root}/settings/global`, { schoolYear: context.schoolYear });
  store.put(`${root}/lesson_notes/g7_Toán_l1`, { ...note(1) });
  const sourceHash = await lessonReviewSourceHash(note(1).content);
  let version = 0;
  const service = createQuizService({ store, appId: 'test', kind: 'material', uuid: () => `v${++version}`, now: () => 1000 });
  const publish = quizId => service.publish(teacher, { quizId, expectedVersion: null, onlyIfLessonMissing: true, expectedLessonHash: sourceHash,
    quiz: { ...context, lesson: '1', content: aiHtml(), title: 'Ôn tập tuần 1', quizData: questions(5), deliveryMode: 'auto', isPublished: true, publishAt: null } });
  const results = await Promise.all([publish('batch-one'), publish('batch-two')]);
  assert.equal(results.filter(result => result.skipped).length, 1);
  const materials = await store.collection(`${root}/materials`).get();
  assert.equal(materials.size, 1);
  assert.equal(materials.docs[0].data().quizData, undefined, 'public metadata never gets the answer key');
  const original = store.get('artifacts/test/server_quizzes/material-batch-one');
  assert.equal(original.quizData.questions.length, 5);
    const revised = await service.publish(teacher, { quizId: 'batch-one', expectedVersion: original.serverVersion, quiz: { ...original, content: aiHtml(), quizData: questions(5), title: 'Ôn tập đã sửa' } });
    assert.equal(revised.quiz.title, 'Ôn tập đã sửa');
    await assert.rejects(service.publish(teacher, { quizId: 'batch-one', expectedVersion: original.serverVersion, quiz: { ...original, content: aiHtml(), quizData: questions(5) } }), /vừa sửa đề/);
    store.put(`${root}/lesson_notes/g7_Toán_l1`, { ...note(1), content: 'Changed source' });
  await assert.rejects(publish('another-id'), /Bài học vừa thay đổi/);
    assert.deepEqual(store.get('artifacts/test/server_quizzes/material-batch-one'), revised.quiz);
});
