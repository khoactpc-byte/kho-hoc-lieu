import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { learningUpdateMetadata, learningUpdateFeed, buildLearningTicker, learningUpdateDestination } from '../src/utils/learningUpdates.js';
import { createNewsPreview } from '../src/utils/newsPreview.js';

const source = { schoolYear: '2026-2027', schoolCode: 'NAN', grade: '7', subject: 'Toán', lesson: '2', updatedAt: 1000,
  content: 'PRIVATE_ANSWER', title: 'PRIVATE_TITLE', authorId: 'PRIVATE_TEACHER', quizData: { correctOptionId: 'a', questions: [{ text: 'PRIVATE_QUESTION' }] },
  quizDocUrl: 'https://private.example/secret', isPublished: true };
test('public learning metadata never contains lesson text, questions, answers, private titles, files or identity', () => {
  for (const kind of ['note', 'quiz', 'material']) {
    const metadata = learningUpdateMetadata(kind, 'one', { ...source, type: kind === 'material' ? 'quick_quiz' : '' });
    assert.ok(metadata);
    assert.equal(JSON.stringify(metadata).includes('PRIVATE'), false);
    assert.deepEqual(Object.keys(metadata).sort(), ['kind', 'sourceId', 'schoolYear', 'schoolCode', 'grade', 'subject', 'lesson', 'updatedAt', 'availableAt', 'enabled', 'isQuiz'].sort());
  }
  assert.equal(learningUpdateMetadata('note', 'one', { ...source, schoolYear: '' }), null);
  assert.equal(learningUpdateMetadata('note', 'bad/path', source), null);
});
test('feed respects publication time, withdrawal, school year, campus and pupil grade', () => {
  const records = [
    learningUpdateMetadata('note', 'note', source),
    learningUpdateMetadata('quiz', 'future', { ...source, isPublished: false, publishAt: 2000 }),
    learningUpdateMetadata('quiz', 'draft', { ...source, isPublished: false, publishAt: null }),
    learningUpdateMetadata('note', 'other-campus', { ...source, schoolCode: 'TQK' }),
    learningUpdateMetadata('note', 'old-year', { ...source, schoolYear: '2025-2026' }),
    learningUpdateMetadata('note', 'other-grade', { ...source, grade: '8' })
  ];
  const context = { schoolYear: '2026-2027', schoolCode: 'NAN', grade: '7', now: 1500 };
  assert.deepEqual(learningUpdateFeed(records, context).map(item => item.id), ['note-note']);
  assert.deepEqual(learningUpdateFeed(records, { ...context, now: 2000 }).map(item => item.id), ['note-note', 'quiz-future']);
  assert.equal(learningUpdateFeed(records, context)[0].title, 'GV vừa cập nhật bài học: Toán 7 · Tuần 2');
  assert.equal(learningUpdateFeed([learningUpdateMetadata('note', 'cleared', { ...source, content: '', quizData: null })], context).length, 0);
});
test('news preview uses actual first class rows, without flattening the entire timetable into prose or executing HTML', () => {
  const { window } = new JSDOM('');
  try {
    const rows = Array.from({ length: 12 }, (_, i) => `<tr onclick="alert(1)"><td>${i + 1}</td><td>Toán</td><td>Văn</td></tr>`).join('');
    const html = `<div><h2>THỜI KHÓA BIỂU</h2><p>Lịch học từ tuần 2.</p><img src="missing"><table style="width:9999px"><thead><tr><th>Tiết</th><th>T2</th><th>T3</th></tr></thead><tbody>${rows}</tbody></table><script>alert(1)</script></div>`;
    const preview = createNewsPreview(window, html), root = window.document.createElement('div'); root.innerHTML = preview.tableHtml;
    assert.equal(preview.summary, 'Lịch học từ tuần 2.');
    assert.equal(root.querySelectorAll('tr').length, 5);
    assert.equal(root.querySelectorAll('[style], [onclick], script, img').length, 0);
    assert.ok(root.textContent.includes('Toán'));
    assert.equal(root.textContent.includes('12'), false);
    assert.equal(createNewsPreview(window, '<p>Thông báo <strong>tuyển sinh</strong></p>').summary, 'Thông báo tuyển sinh');
  } finally { window.close(); }
});

test('grade 8 ticker filters all public and live sources before limiting, and excludes general news', () => {
  const context = { schoolYear: source.schoolYear, schoolCode: 'NAN', student: true, grade: '8', selectedGrade: '6', now: 10000 };
  const records = Array.from({ length: 30 }, (_, i) => learningUpdateMetadata('note', `other-${i}`, { ...source, grade: '9', updatedAt: 9000 + i }));
  records.push(learningUpdateMetadata('note', 'mine', { ...source, grade: '8' }));
  records.push({ kind: 'news', sourceId: 'general', enabled: true, schoolYear: source.schoolYear, schoolCode: 'NAN', grade: '8', updatedAt: 9999, title: 'Tuyển sinh' });
  const notes = [{ ...source, id: 'note-six', grade: '6' }, { ...source, id: 'note-eight', grade: '8' }];
  const quizzes = [{ ...source, id: 'quiz-seven', grade: '7' }, { ...source, id: 'quiz-eight', grade: '8' }];
  const materials = [{ ...source, id: 'file-six', grade: '6', url: 'https://example.test/lesson' },
    { ...source, id: 'quick-eight', grade: '8', type: 'quick_quiz' }];
  const feed = buildLearningTicker({ records, notes, quizzes, materials, ...context });
  assert.deepEqual(feed.map(item => item.id), ['note-mine', 'note-note-eight', 'quiz-quiz-eight', 'material-quick-eight']);
  assert.ok(feed.every(item => item.targetGrade === '8'));
  assert.equal(feed.some(item => /Tuyển sinh/.test(item.title)), false);
  assert.deepEqual(buildLearningTicker({ records, notes, quizzes, materials, ...context, grade: '' }), [], 'unknown profile grade never defaults to all grades');
  const withdrawn = buildLearningTicker({ ...context, records: [learningUpdateMetadata('quiz', 'quiz-eight', { ...source, grade: '8' })],
    quizzes: [{ ...source, id: 'quiz-eight', grade: '8', isPublished: false, publishAt: null }] });
  assert.deepEqual(withdrawn, [], 'fresh withdrawal takes precedence over cached public metadata');
});

test('quick-open validates account grade and campus and routes to the correct lesson or quiz section', () => {
  const context = { grade: '8', schoolCode: 'NAN' };
  const [item] = learningUpdateFeed([learningUpdateMetadata('quiz', 'exam', { ...source, grade: '8' })], { ...context, schoolYear: source.schoolYear });
  assert.deepEqual(learningUpdateDestination(item, context), { grade: '8', subject: 'Toán', lesson: '2', sourceId: 'exam', section: 'quiz' });
  assert.equal(learningUpdateDestination({ ...item, targetGrade: '6' }, context), null);
  assert.equal(learningUpdateDestination({ ...item, targetSchoolCode: 'TQK' }, context), null);
  assert.equal(learningUpdateDestination(item, { ...context, grade: '' }), null);
  assert.equal(learningUpdateDestination({ ...item, isAuto: false }, context), null);
  assert.equal(learningUpdateDestination({ ...item, sourceKind: 'material' }, context).section, 'quickQuiz');
  assert.equal(learningUpdateDestination({ ...item, iconType: 'note' }, context).section, 'lesson');
});
