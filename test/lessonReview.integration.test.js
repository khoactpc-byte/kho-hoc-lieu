import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extractLessonReviewEssays, lessonReviewPrompt, prepareLessonReview, prepareLessonReviewContent } from '../src/utils/lessonReview.js';
import { clearLessonReview } from '../src/services/lessonReview.js';
import { studentHtml } from '../netlify/lib/studentHtml.mjs';
import { createQuizContentTools } from '../src/utils/quizContent.js';
import { JSDOM } from 'jsdom';
import { buildSelfQuizQuestionsForStudent, gradeSelfQuizSubmission, parseSelfQuizFromHtml } from '../src/utils/selfQuiz.js';
import { createQuizService } from '../netlify/lib/serverQuiz.mjs';
import { memoryStore } from './helpers/memoryStore.js';
import { aiCompletionIssue, renderedQuizMathIssue } from '../src/utils/quizQuality.js';
import { prepareAiLessonReview } from '../src/utils/aiLessonReview.js';
import { lessonReviewBatchPayload } from '../src/utils/lessonReviewBatch.js';
import { generateQuickLessonReview, generateVerifiedLessonReview } from '../src/services/verifiedLessonReview.js';

const root = 'artifacts/test/public/data';
const teacher = { uid: 'teacher', role: 'teacher', schoolCode: 'NAN', grades: ['9'], subjects: ['Toán'] };
const student = { uid: 'student', role: 'student', studentId: 's1', accessCode: 'HS1', schoolCode: 'NAN', grade: '9', schoolYear: '2026-2027' };
const scope = { schoolYear: '2026-2027', schoolCode: 'NAN', grade: '9', subject: 'Toán', lesson: '5' };
const draft = count => ({ questions: Array.from({ length: count }, (_, index) => ({ id: `q${index + 1}`, text: `${index + 1} + 1 = ?`,
  options: ['a', 'b', 'c', 'd'].map((id, option) => ({ id, text: String(index + option + 1) })), correctOptionId: 'b', points: 1 })) });
const aiControls = () => Array.from({ length: 5 }, (_, index) => `<p>Câu ${index + 1} (2,0 điểm): Tính ${index + 1} + 1?</p>` + ['A', 'B', 'C', 'D'].map((letter, option) => `<label><input type="radio" name="q${index + 1}" value="${letter}"> ${letter}. ${option + 1}</label><br/>`).join('')).join('') + '<div class="teacher-only"><h3>ĐÁP ÁN VÀ BIỂU ĐIỂM TRẮC NGHIỆM</h3><p>Đáp án: 1B 2C 3D 4A 5B</p></div>';

test('5, 10 and automatic review counts survive publishing and student attempts on both paths', async () => {
  for (const [count, mode] of [[5, '5'], [10, '10'], [3, 'auto'], [7, 'auto'], [20, 'auto']]) {
    const prepared = prepareLessonReview(draft(count), mode);
    assert.equal(prepared.error, undefined);
    const { quizData } = prepared;
    assert.equal(quizData.questionCountPerAttempt, count);
    const questions = buildSelfQuizQuestionsForStudent(quizData);
    assert.equal(questions.length, count, 'legacy clients keep every approved review question');
    const result = gradeSelfQuizSubmission({ quizData, answersByQuestionId: Object.fromEntries(questions.map(q => [q.id, q.correctOptionId])) });
    assert.equal(result.percent, 100);
    const store = memoryStore();
    store.put(`${root}/settings/global`, { schoolYear: scope.schoolYear });
    store.put(`${root}/students/s1`, { ...student, fullName: 'Học sinh thử', className: '9A', status: 'active' });
    let sequence = 0;
    const service = createQuizService({ store, appId: 'test', kind: 'material', now: () => 1000, uuid: () => `review-${++sequence}`, choose: () => 0 });
    await service.publish(teacher, { quizId: 'review', expectedVersion: null, quiz: { ...scope, content: '<p>Ôn tập</p>', deliveryMode: 'auto', isPublished: true, quizData } });
    const publicData = (await store.doc(`${root}/materials/review`).get()).data();
    assert.equal(publicData.questionCount, count, 'student list advertises the actual question count');
    assert.equal(publicData.quizData, undefined, 'public metadata never contains the answer key');
    const attempt = await service.start(student, { quizId: 'review' });
    assert.equal(attempt.quizData.questions.length, count);
    assert.equal(JSON.stringify(attempt).includes('correctOptionId'), false);
  }
});

test('review validation rejects mismatched counts, malformed options and missing answers anywhere', () => {
  assert.match(lessonReviewPrompt('5'), /đúng 5 câu/);
  assert.match(lessonReviewPrompt('auto'), /độ dài/);
  assert.ok(prepareLessonReview(draft(4), '5').error);
  assert.ok(prepareLessonReview(draft(11), '10').error);
  for (const count of [0, 1, 2, 21]) assert.ok(prepareLessonReview(draft(count), 'auto').error);
  const missing = draft(10); missing.questions[9].correctOptionId = '';
  assert.match(prepareLessonReview(missing, '10').error, /Câu 10/);
  const options = draft(5); options.questions[0].options[3].text = '';
  assert.match(prepareLessonReview(options, '5').error, /Câu 1/);
});

test('real AI handler requests selected count and ignores responses after closing or changing lesson', async t => {
  const page = new JSDOM('').window; t.after(() => page.close());
  const source = await readFile('src/App.jsx', 'utf8');
  const handler = source.slice(source.indexOf('  const handleGenerateAI ='), source.indexOf('  const formatAiText ='));
  const state = { response: '', error: '', loading: false }, payloads = [];
  let resolveResponse;
  const context = { isAiLoading: false, isSavingQuiz: false, aiResponse: '', window: page, lessonReviewBatchPayload, generateVerifiedLessonReview, generateQuickLessonReview, aiReviewMode: "quick", validateLessonReviewMath: () => [],
    setAiSaveError: () => {}, setAiReviewStatus: () => {}, aiGenerationRef: { current: 0 }, IS_LOCAL_PREVIEW: false,
    contentEditableRef: { current: null }, aiPurpose: 'quick', aiQuestionTemplate: '5', aiEssayCount: 2, aiContextContent: 'Bài học về căn bậc hai', aiPrompt: 'Ôn tập',
    ...{ selectedGrade: '9', selectedSubject: 'Toán', selectedLesson: '5' }, getWeekDisplayName: value => `Tuần ${value}`,
    getFormulaFormatInstruction: () => '', lessonReviewPrompt,
    setIsAiLoading: value => { state.loading = value; }, setAiError: value => { state.error = value; }, setAiResponse: value => { state.response = value; }, setAiPrompt: () => {},
    generateWithGeminiFallback: async payload => { payloads.push(payload); return new Promise(resolve => { resolveResponse = resolve; }); },
    aiCompletionIssue, extractAiText: value => value.text, getAiEmptyReason: () => 'Trống' };
  const create = () => Function(...Object.keys(context), handler + ';return handleGenerateAI;')(...Object.values(context));
  const pending = create()();
  assert.match(payloads[0].contents[0].parts[0].text, /đúng 5 câu/);
  assert.match(payloads[0].contents[0].parts[0].text, /đúng 2 câu tự luận/);
  assert.equal(payloads[0].contents[0].parts[0].text.includes('40 cau'), false);
  context.aiGenerationRef.current += 1;
  resolveResponse({ data: { text: 'OUTDATED RESULT' } }); await pending;
  assert.equal(state.response, '');
  context.aiContextContent = ''; state.loading = false;
  await create()();
  assert.match(state.error, /Khối 9 · Tuần 5/);
  assert.equal(payloads.length, 1, 'empty source cannot generate questions outside the lesson');
  context.aiContextContent = 'Bài học về căn bậc hai'; state.loading = false;
  const partial = create()();
  resolveResponse({ data: { text: 'Câu 1. Đã bị cắt', candidates: [{ finishReason: 'MAX_TOKENS' }] } });
  await partial;
  assert.equal(state.response, '');
  assert.match(state.error, /chưa hoàn tất/);
});

test('one through five supplementary essays survive parsing, private storage, student display and export', async () => {
  for (const count of [1, 2, 3, 4, 5]) {
    const body = '<h3>TỰ LUẬN</h3>' + Array.from({ length: count }, (_, index) => `<p>Bài ${index + 1}. Giải thích kết quả ${index + 1}.<br/>Nêu các bước.</p>`).join('') + '<div class="teacher-only"><p>Đáp án: ESSAY_SECRET</p></div>';
    const essays = extractLessonReviewEssays(studentHtml(body));
    assert.equal(essays.length, count);
    assert.equal(essays.some(question => question.text.includes('ESSAY_SECRET')), false);
    const prepared = prepareLessonReview(draft(5), '5', { essayCount: count, essayQuestions: essays });
    assert.equal(prepared.error, undefined);
    prepared.quizData.essayQuestions[0].answer = 'PRIVATE_FIELD';
    const store = memoryStore();
    store.put(`${root}/settings/global`, { schoolYear: scope.schoolYear });
    store.put(`${root}/students/s1`, { ...student, fullName: 'Học sinh thử', className: '9A', status: 'active' });
    let sequence = 0;
    const service = createQuizService({ store, appId: 'test', kind: 'material', now: () => 1000, uuid: () => `essay-${++sequence}`, choose: () => 0 });
    await service.publish(teacher, { quizId: 'review', expectedVersion: null, quiz: { ...scope, content: body, deliveryMode: 'auto', isPublished: true, quizData: prepared.quizData } });
    const publicData = (await store.doc(`${root}/materials/review`).get()).data();
    assert.equal(publicData.essayQuestionCount, count);
    assert.equal(publicData.essayQuestions, undefined);
    const attempt = await service.start(student, { quizId: 'review' });
    assert.equal(attempt.quizData.essayQuestions.length, count);
    assert.equal(attempt.quizData.questions.length, 5);
    assert.equal(JSON.stringify(attempt).includes('PRIVATE_FIELD'), false);
    const exported = await service.studentDocument(student, { quizId: 'review' });
    assert.ok(exported.html.includes(`Bài ${count}.`));
    assert.equal(exported.html.includes('ESSAY_SECRET'), false);
    await clearLessonReview({ ...publicData, id: 'review' }, { serverEnabled: true, request: (action, payload) => service[action](teacher, payload) });
    const cleared = (await store.doc(`${root}/materials/review`).get()).data();
    assert.equal(cleared.hasContent, false);
    assert.equal((await service.start(student, { quizId: 'review' })).pending, true, 'removing a chip also prevents opening an old direct link');
  }
  assert.ok(prepareLessonReview(draft(5), '5', { essayCount: 2, essayQuestions: [{ text: 'Chỉ có một câu' }] }).error);
  assert.ok(prepareLessonReview(draft(5), '5', { essayCount: 6, essayQuestions: Array.from({ length: 6 }, () => ({ text: 'Câu hỏi' })) }).error);
});

test('quick removal preserves concurrent edits and uses the legacy fallback only when configured', async () => {
  const requests = [];
  await assert.rejects(clearLessonReview({ id: 'review', type: 'quick_quiz', serverVersion: 'original', updatedAt: 100 }, { serverEnabled: true, request: async (action, payload) => {
    requests.push([action, payload]);
    throw new Error('Đề vừa thay đổi');
  }, clearLegacy: () => assert.fail('cannot fall back to deleting a public record after version conflict') }), /vừa thay đổi/);
  assert.equal(requests[0][0], 'clear');
  assert.equal(requests[0][1].expectedVersion, 'original', 'delete must match the version shown to the teacher');
  let deleted = '';
  await clearLessonReview({ id: 'legacy', type: 'quick_quiz' }, { serverEnabled: false, clearLegacy: async id => { deleted = id; } });
  assert.equal(deleted, 'legacy');
});

test('formatted AI output separates five multiple-choice questions, two essays and private answers', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createQuizContentTools(page);
    const mc = Array.from({ length: 5 }, (_, index) => `<p>Câu ${index + 1}. Tính ${index + 1} + 1?</p><p>A. 1<br/>B. 2<br/>C. 3<br/>D. 4</p>`).join('');
    const html = tools.formatAi(`${mc}<h3>TỰ LUẬN</h3><p>Bài 1. Trình bày cách giải.</p><p>Bài 2. Giải thích kết quả.</p><div class="teacher-only"><p>Đáp án: 1B 2C 3D 4A 5B</p><p>Gợi ý tự luận: PRIVATE_ESSAY_KEY</p></div>`);
    const parsed = parseSelfQuizFromHtml(html);
    const essays = extractLessonReviewEssays(tools.split(html).question);
    const prepared = prepareLessonReview(parsed, '5', { essayCount: 2, essayQuestions: essays });
    assert.equal(prepared.error, undefined);
    assert.equal(prepared.quizData.questions.length, 5);
    assert.equal(prepared.quizData.essayQuestions.length, 2);
    assert.equal(JSON.stringify(prepared.quizData.essayQuestions).includes('PRIVATE_ESSAY_KEY'), false);
    assert.equal(prepared.quizData.questions.reduce((sum, question) => sum + question.points, 0), 10);
  } finally { page.close(); }
});

test('AI controls and scored question headings can be saved without visible input or label markup', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createQuizContentTools(page);
    for (const source of [aiControls(), aiControls().replace(/<\/?(?:label|input)\b[^>]*>/g, tag => tag.replace(/</g, '&lt;').replace(/>/g, '&gt;'))]) {
      const value = prepareLessonReviewContent(source, '5', 0, { format: tools.formatAi, split: tools.split });
      assert.equal(value.error, undefined);
      assert.equal(value.quizData.questions.length, 5);
      assert.deepEqual(value.quizData.questions.map(question => question.correctOptionId), ['b', 'c', 'd', 'a', 'b']);
      assert.equal(/(?:<|&lt;)(?:input|label)\b/i.test(value.content), false);
      assert.equal(value.quizData.questions.some(question => question.text.includes('điểm')), false);
    }
  } finally { page.close(); }
});

test('real review Save handler shows validation and write errors, keeps output, and blocks duplicate writes', async () => {
  const source = await readFile('src/App.jsx', 'utf8');
  const handler = source.slice(source.indexOf('  const appendAiToQuickQuiz ='), source.indexOf('  const appendAiToQuiz ='));
  const page = new JSDOM('').window;
  try {
    const tools = createQuizContentTools(page), updates = [], errors = [], saving = [];
    let writes = 0, rejectWrite;
    const context = { quizContextRef: { current: 'same' }, aiSaveRequestRef: { current: null }, isSavingQuiz: false,
      aiResponseContentRef: { current: null }, renderedQuizMathIssue,
      aiResponse: aiControls(), user: { uid: 'teacher' }, selectedGrade: '6', selectedSubject: 'Toán', selectedLesson: '1',
      activeSchoolYear: '2026-2027', canWriteCurrentSchoolYear: true, teacherCanUseScope: () => true, aiQuestionTemplate: '5', aiEssayCount: 0,
      currentContentSchoolCode: 'NAN', SERVER_QUIZ_ENABLED: false, db: {}, appId: 'test', collection: () => ({}),
      prepareAiLessonReview: (text, count, essays) => prepareAiLessonReview(text, count, essays, { windowObject: page, format: tools.formatAi, split: tools.split }),
      getWeekDisplayName: lesson => `Tuần ${lesson}`, showNotification: () => {}, setAiSaveError: error => errors.push(error), setIsSavingQuiz: value => saving.push(value),
      setAiResponse: value => updates.push(['response', value]), setShowAiModal: value => updates.push(['modal', value]), setViewingMaterial: value => updates.push(['material', value]),
      addDoc: async () => { writes++; return new Promise((_resolve, reject) => { rejectWrite = reject; }); } };
    const create = () => Function(...Object.keys(context), handler + ';return appendAiToQuickQuiz;')(...Object.values(context));
    const save = create(), pending = save();
    assert.deepEqual(saving, [true]);
    await save(); assert.equal(writes, 1, 'a second click cannot create another material');
    rejectWrite(new Error('Mất kết nối'));
    assert.equal((await pending).ok, false);
    assert.match(errors.at(-1), /Mất kết nối/);
    assert.deepEqual(updates, [], 'failed saves keep the output and modal intact');
    assert.equal(saving.at(-1), false);
    context.aiQuestionTemplate = '10';
    assert.equal((await create()()).ok, false);
    assert.match(errors.at(-1), /Tách được 5 câu/);
    assert.equal(writes, 1);
    context.aiQuestionTemplate = '5';
    context.addDoc = async (_collection, value) => { writes++; assert.equal(value.quizData.questions.length, 5); return { id: 'saved' }; };
    assert.equal((await create()()).ok, true);
    assert.equal(updates.find(([name]) => name === 'material')[1].id, 'saved');
    assert.deepEqual(updates.find(([name]) => name === 'modal'), ['modal', false]);
    const preview = page.document.createElement('div'); preview.innerHTML = '<mjx-merror data-mjx-error="Unknown command"></mjx-merror>';
    context.aiResponseContentRef.current = preview;
    assert.equal((await create()()).ok, false);
    assert.match(errors.at(-1), /không hiển thị được/);
    assert.equal(writes, 2, 'MathJax errors cannot reach storage');
  } finally { page.close(); }
});
