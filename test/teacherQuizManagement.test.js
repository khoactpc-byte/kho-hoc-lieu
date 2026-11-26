import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTeacherQuizManagement, quizScoreLabel } from '../src/utils/teacherQuizManagement.js';

const profile = { role: 'teacher', schoolCode: 'NAN', grades: ['8'], subjects: ['Toán'] };
const scope = { schoolCode: 'NAN', schoolYear: '2026-2027', grade: '8', subject: 'Toán', lesson: '18' };
const quiz = { ...scope, id: 'exam', title: 'Kiểm tra HK1', isPublished: true };
const students = ['1', '2'].map(id => ({ id, accessCode: `HS0${id}`, fullName: 'Cùng họ tên', className: '8A', schoolCode: 'NAN', schoolYear: scope.schoolYear }));
const build = data => buildTeacherQuizManagement({ profile, schoolYear: scope.schoolYear, quizzes: [quiz], students, isVisible: item => item.isPublished, ...data });
test('quiz management isolates assignments/year/campus and counts actual student identities once, including exam weeks', () => {
  const other = [{ schoolCode: 'TQK' }, { grade: '9' }, { subject: 'Ngữ Văn' }, { schoolYear: '2025-2026' }];
  const rows = build({ quizzes: [quiz, ...other.map((change, i) => ({ ...quiz, ...change, id: `outside-${i}` }))],
    students: [...students, { ...students[0], id: 'duplicate', schoolYear: '' }, { ...students[0], id: 'old', schoolYear: '2025-2026' }, { ...students[0], id: 'outside', accessCode: 'OTHER', schoolCode: 'TQK' }, { ...students[0], id: 'dropped', accessCode: 'DROP', status: 'dropped' }],
    results: [{ ...scope, quizId: 'exam', studentId: '1', studentAccessCode: 'HS01', score: 8, total: 10, submittedAt: 1 },
      { ...scope, quizId: 'exam', studentId: '1', studentAccessCode: 'HS01', score: 0, total: 10, submittedAt: 2 },
      { ...scope, quizId: 'exam', studentName: 'Cùng họ tên', score: 10, total: 10 },
      { ...scope, schoolYear: '2025-2026', quizId: 'exam', studentAccessCode: 'HS02', score: 10 }] });
  assert.equal(rows.length, 1); assert.equal(rows[0].lesson, '18');
  assert.deepEqual([rows[0].expectedCount, rows[0].submittedCount, rows[0].missingCount], [2, 1, 1]);
  assert.equal(rows[0].rows.find(row => row.student.accessCode === 'HS01').quizScore, '0/10');
  assert.equal(rows[0].rows.find(row => row.student.accessCode === 'HS02').submitted, false);
});
test('AI draft essays remain pending until reviewed, and teacher zero scores are retained', () => {
  const row = build({ handwritten: [{ ...scope, studentAccessCode: 'HS01', aiScore: 7, aiMaxScore: 10, aiStatus: 'graded' },
    { ...scope, studentAccessCode: 'HS02', status: 'teacher_reviewed', teacherScore: 0, teacherMaxScore: 10, aiScore: 8 }] })[0];
  assert.equal(row.submittedCount, 2); assert.equal(row.pendingCount, 1);
  assert.equal(row.rows.find(item => item.student.accessCode === 'HS02').essayScore, '0/10');
});
test('wrong quiz, wrong scope and stale identity attempts cannot count as submissions', () => {
  const row = build({ results: [{ ...scope, quizId: 'other', studentAccessCode: 'HS01' }, { ...scope, quizId: 'exam', studentId: '1', studentAccessCode: 'STALE' }],
    handwritten: [{ ...scope, quizId: 'other', studentAccessCode: 'HS02' }, { ...scope, lesson: '19', studentAccessCode: 'HS02' }] })[0];
  assert.equal(row.submittedCount, 0); assert.equal(row.missingCount, 2);
  assert.deepEqual(build({ profile: null }), []);
});
test('draft publication status and point display do not invent scores', () => {
  assert.equal(build({ quizzes: [{ ...quiz, isPublished: false }] })[0].available, false);
  assert.equal(quizScoreLabel(undefined, 10), '—');
  assert.equal(quizScoreLabel('', 10), '—');
  assert.equal(quizScoreLabel('2,5', 4), '2,5/4');
});
