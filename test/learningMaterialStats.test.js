import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLearningMaterialRows } from '../src/utils/learningMaterialStats.js';

const base = { schoolCode: 'NAN', schoolYear: '2026-2027', grade: '8', subject: 'Toán', lesson: '2' };
const visible = item => item.isPublished;
test('learning material weeks combine content without duplicate weeks and compute the missing complement', () => {
  const rows = buildLearningMaterialRows({ schoolYear: base.schoolYear,
    notes: [{ ...base, content: '<p>Lesson</p>' }, { ...base, lesson: '3', content: '<p><br></p>' }],
    materials: [{ ...base, lesson: '10', url: 'https://example.com' }, { ...base, lesson: '5', type: 'quick_quiz' }],
    quizzes: [{ ...base, isPublished: true }, { ...base, lesson: '4', isPublished: false }], isQuizVisible: visible });
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].lessonList, ['2', '10']);
  assert.equal(rows[0].lessonCount, 2);
  assert.equal(rows[0].missingLessons.length, 30);
  assert.ok(['10', '18', '26', '35'].every(week => !rows[0].missingLessons.includes(week)));
  assert.equal(rows[0].missingLessons.includes('2'), false);
  assert.equal(rows[0].missingLessons.includes('3'), true);
  assert.equal(rows[0].weeks[0].quizzes.length, 1);
  assert.deepEqual([rows[0].materialCount, rows[0].noteCount, rows[0].quizCount], [1, 1, 1]);
});
test('teacher scope excludes other campuses, grades, subjects and years, while including empty assignments', () => {
  const profile = { role: 'teacher', schoolCode: 'NAN', grades: ['8', '9'], subjects: ['Toán'] };
  const rows = buildLearningMaterialRows({ schoolYear: base.schoolYear, schoolCode: 'NAN', teacherProfile: profile,
    grades: profile.grades, subjects: profile.subjects, seedEmpty: true,
    notes: [base, { ...base, content: 'valid' }, ...[{ schoolCode: 'TQK' }, { grade: '7' }, { subject: 'Ngữ Văn' }, { schoolYear: '2025-2026' }].map(change => ({ ...base, ...change, content: 'outside scope' }))] });
  assert.deepEqual(rows.map(row => row.grade), ['8', '9']);
  assert.equal(rows[0].noteCount, 1);
  assert.equal(rows[1].missingLessons.length, 31);
});
test('admin links retain campus identity and legacy yearless lessons, and reject invalid week numbers', () => {
  const rows = buildLearningMaterialRows({ schoolYear: base.schoolYear, grades: ['8'],
    notes: [{ ...base, schoolYear: '', content: 'legacy' }, { ...base, schoolCode: 'TQK', content: 'other campus' },
      { ...base, lesson: '99', content: 'invalid week' }] });
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => row.lessonList.join() === '2'));
  assert.notEqual(rows[0].key, rows[1].key);
  assert.equal(buildLearningMaterialRows({ schoolYear: base.schoolYear, notes: [{ ...base, content: 'valid' }], grade: '9' }).length, 0);
});
