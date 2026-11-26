import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { prepareTeacherQuizDraft, selfQuizDraftToHtml } from '../src/utils/teacherQuizDraft.js';

const question = { id: 'q1', text: '2 + 3 = ?', options: [{ id: 'a', text: '4' }, { id: 'b', text: '5' }], correctOptionId: 'b', points: 10 };
const draft = () => ({ questions: [structuredClone(question)], shuffleQuestions: false, shuffleOptions: false, showScoreAfterSubmit: false });

test('one save writes content, answers and self-grading together; invalid or failed saves keep drafts', async () => {
  const source = (await readFile('src/App.jsx', 'utf8')).replace(/\r\n?/g, '\n');
  const handlers = source.slice(source.indexOf('  const handleSaveQuiz = async'), source.indexOf('  const handleClearQuiz = async'));
  const content = '<p>Original question with image</p><div class="teacher-only">Original rubric</div>';
  const calls = [], changes = [], notifications = [];
  const context = { quizPublishNow: false, quizPublishAt: '', quizDeliveryMode: 'auto', quizScoreTarget: null,
    quizId: 'quiz-1', user: { uid: 'teacher' }, isLoadingQuiz: false, isSavingQuiz: false,
    quizContextRef: { current: 'same' }, getCurrentQuizContent: () => content,
    stripHtmlToText: text => text.replace(/<[^>]*>/g, ''), selfQuizDraft: draft(), prepareTeacherQuizDraft, selfQuizDraftToHtml, quizTitle: 'Đề mới',
    showNotification: (...args) => notifications.push(args),
    persistQuiz: async (...args) => { calls.push(args); return { ok: true }; },
    setQuizData: data => changes.push(['quiz', data]), setSelfQuizDraft: data => changes.push(['draft', data]),
    syncQuizPartsFromContent: text => changes.push(['content', text]) };
  const makeSave = () => Function(...Object.keys(context), handlers + ';return handleSaveQuiz;')(...Object.values(context));
  assert.equal((await makeSave()()).ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], content, 'original rich HTML and private rubric stay intact');
  assert.equal(calls[0][1], false, 'saving an unpublished exam does not publish it');
  assert.equal(calls[0][3].quizData.questions.length, 1);
  assert.equal(calls[0][3].quizData.shuffleQuestions, false);
  assert.equal(calls[0][3].quizData.showScoreAfterSubmit, false);
  calls.length = 0; changes.length = 0;
  context.selfQuizDraft.questions.push({ ...question, id: 'q2', text: '' });
  assert.equal((await makeSave()()).ok, false);
  assert.equal(calls.length, 0, 'normalization cannot silently discard an incomplete question');
  assert.equal(changes.length, 0);
  context.selfQuizDraft = draft();
  context.persistQuiz = async () => ({ ok: false });
  assert.equal((await makeSave()()).ok, false);
  assert.equal(changes.length, 0);
  context.persistQuiz = async () => { context.quizContextRef.current = 'another'; return { ok: true }; };
  await makeSave()();
  assert.equal(changes.length, 0, 'a late save cannot replace another exam draft');
  context.quizContextRef.current = 'same'; context.getCurrentQuizContent = () => '';
  context.persistQuiz = async (...args) => { calls.push(args); return { ok: true }; };
  await makeSave()({ publishNow: true, publishAt: '', deliveryMode: 'auto' });
  assert.equal(calls[0][1], true);
  assert.ok(calls[0][0].includes('2 + 3 = ?'), 'questions composed from scratch get an archival document');
  assert.ok(calls[0][0].includes('teacher-only'));
  assert.ok(notifications.length > 0);
});

test('teacher draft validation retains settings and safely serializes a question-only exam', () => {
  const value = draft(); value.questions[0].text = '<script>alert(1)</script> & comparison';
  const html = selfQuizDraftToHtml(value);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.equal(html.includes('<script>'), false);
  const prepared = prepareTeacherQuizDraft(value, '<p>Trắc nghiệm 10 điểm</p>');
  assert.equal(prepared.quizData.shuffleOptions, false);
  assert.equal(prepared.quizData.questions.length, 1);
  value.questions[0].correctOptionId = 'c';
  assert.ok(prepareTeacherQuizDraft(value, '').error.includes('đáp án đúng'));
});

test('preview defaults to a student-safe projection and results distinguish provisional AI from reviewed scores', async () => {
  const directory = await mkdtemp(resolve('node_modules/.quiz-simple-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  page.MathJax = { typesetPromise: async () => {} };
  let root;
  try {
    await build({ entryPoints: ['src/components/QuickQuizPreview.jsx', 'src/components/SelfQuizTeacherTools.jsx'], outdir: directory,
      bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, packages: 'external', jsx: 'automatic' });
    const { default: Preview } = await import(pathToFileURL(join(directory, 'QuickQuizPreview.mjs')));
    const { default: Tools } = await import(pathToFileURL(join(directory, 'SelfQuizTeacherTools.mjs')));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    const content = '<p>Public exam</p><div class="teacher-only">PRIVATE RUBRIC</div>';
    const click = label => act(async () => [...page.document.querySelectorAll('button')].find(button => button.textContent.trim() === label).click());
    await act(async () => root.render(React.createElement(Preview, { content, onClose: () => {} })));
    assert.ok(page.document.querySelector('.quick-quiz-preview').textContent.includes('Public exam'));
    assert.equal(page.document.querySelector('.quick-quiz-preview').textContent.includes('PRIVATE RUBRIC'), false);
    await click('Bản giáo viên');
    assert.ok(page.document.querySelector('.quick-quiz-preview').textContent.includes('PRIVATE RUBRIC'));
    await act(async () => root.render(React.createElement(Preview, { key: 'auto', content, quizData: draft(), deliveryMode: 'auto', onClose: () => {} })));
    assert.ok(page.document.querySelector('.quick-quiz-preview').textContent.includes(question.text));
    assert.equal(page.document.querySelector('.quick-quiz-preview').textContent.includes('Đáp án:'), false);
    await click('Bản giáo viên');
    assert.ok(page.document.querySelector('.quick-quiz-preview').textContent.includes('Đáp án: B'));
    const students = ['An', 'Bình', 'Chi'].map((fullName, index) => ({ fullName, accessCode: 'HS' + index, className: '8A', schoolYear: '2026-2027' }));
    const open = [], reset = [];
    const props = { currentQuizResults: [{ id: 'r1', studentName: 'An', studentAccessCode: 'HS0', score: 4, total: 5, answers: [{ questionText: question.text, selectedOptionId: 'b', correctOptionId: 'b', isCorrect: true }] }],
      handwrittenSubmissions: [{ id: 'e1', studentName: 'Bình', studentAccessCode: 'HS1', aiScore: 4, aiMaxScore: 5, status: 'submitted' }],
      students, selectedGrade: '8', currentSchoolYear: '2026-2027', showQuizResults: true, showSelfQuizBuilder: false, showWorkTabs: false,
      onOpenHandwrittenSubmission: key => open.push(key), onResetStudentAttempt: key => reset.push(key) };
    await act(async () => root.render(React.createElement(Tools, props)));
    assert.equal(page.document.querySelectorAll('tbody > tr').length, 3);
    assert.ok(page.document.querySelector('tbody').textContent.includes('AI gợi ý: 4'));
    assert.equal([...page.document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Reset'), false);
    await click('Chờ chấm (1)');
    assert.equal(page.document.querySelectorAll('tbody > tr').length, 1);
    const cells = page.document.querySelector('tbody tr').children;
    assert.equal(cells[3].textContent, '—Chưa duyệt tự luận', 'an AI draft is excluded from the official total');
    await click('Chấm tự luận'); assert.deepEqual(open, ['code:HS1']);
    await click('Cho làm lại…'); assert.deepEqual(reset, ['code:HS1']);
    await click('Chưa làm (1)'); assert.ok(page.document.querySelector('tbody').textContent.includes('Chi'));
    await click('Đã chấm (1)'); await click('Xem trắc nghiệm');
    assert.ok(page.document.querySelector('tbody').textContent.includes('Chọn: B · Đáp án: B · Đúng'));
    await act(async () => root.render(React.createElement(Tools, { ...props, showQuizResults: false, showSelfQuizBuilder: true, selfQuizDraft: draft(), embedded: true })));
    assert.equal([...page.document.querySelectorAll('button')].some(button => button.textContent.includes('Lưu trắc nghiệm')), false, 'embedded composer has only the main Save button');
  } finally {
    if (root) await act(async () => root.unmount());
    page.close(); for (const name of names) { if (previous[name] === undefined) delete globalThis[name]; else globalThis[name] = previous[name]; }
    await rm(directory, { recursive: true, force: true });
  }
});
