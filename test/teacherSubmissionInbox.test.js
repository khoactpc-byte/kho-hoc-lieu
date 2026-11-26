import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTeacherSubmissionInbox as inbox, submissionKind, submissionSeenStorageKey, submissionTime, unreadSubmission } from '../src/utils/teacherSubmissionInbox.js';

const profile = { id: 'teacher-one', role: 'teacher', schoolCode: 'NAN', grades: ['6', '8'], subjects: ['Toán', 'Ngữ Văn'], subjectsByGrade: { 6: ['Toán'], 8: ['Ngữ Văn'] } };
const schoolYear = '2026-2027';
const scope = { schoolCode: 'NAN', schoolYear, grade: '6', subject: 'Toán', lesson: '18' };
const student = { id: 's1', accessCode: 'HS1', fullName: 'Học sinh mẫu', className: '6A', schoolCode: 'NAN', schoolYear };
const result = { ...scope, id: 'r1', quizId: 'q1', studentAccessCode: 'HS1', studentId: 's1', score: 0, total: 5, submittedAt: 10000 };
const essay = { ...scope, id: 'e1', quizId: 'q1', studentAccessCode: 'HS1', studentId: 's1', aiScore: 2, aiMaxScore: 5, submittedAt: 11000 };
const options = { profile, schoolYear, students: [student], quizzes: [{ ...scope, id: 'q1', title: 'Thi học kỳ 1', dueAt: 10500 }] };

test('inbox joins quiz and essay, preserves zero, shows real deadline and retains unread receipts after grading', () => {
  const [row] = inbox({ ...options, results: [result], handwritten: [essay] });
  assert.equal(row.kind, 'exam'); assert.equal(row.pending, true); assert.equal(row.late, true);
  assert.equal(row.quizScore, '0/5'); assert.equal(row.attempts.length, 2); assert.equal(row.canGrade, true);
  const seen = new Set(row.receiptKeys); assert.equal(unreadSubmission(row, seen), false);
  const [graded] = inbox({ ...options, results: [result], handwritten: [{ ...essay, teacherScore: 0, teacherMaxScore: 5, status: 'teacher_reviewed' }] });
  assert.equal(graded.pending, false); assert.equal(graded.essayScore, '0/5'); assert.equal(unreadSubmission(graded, seen), false);
  const [resubmitted] = inbox({ ...options, results: [{ ...result, submittedAt: 12000 }], handwritten: [essay] });
  assert.equal(unreadSubmission(resubmitted, seen), true);
});

test('inbox excludes wrong year/campus/assigned subject, names-only identity, mismatched codes and exit events', () => {
  const rows = inbox({ ...options, results: [result, { ...result, id: 'wrong-school', schoolCode: 'TQK' }, { ...result, id: 'wrong-year', schoolYear: '2025-2026' },
    { ...result, id: 'wrong-subject', subject: 'Ngữ Văn' }, { ...result, id: 'mismatch', studentAccessCode: 'OTHER' },
    { ...scope, id: 'name-only', studentName: student.fullName, submittedAt: 10000 }],
  handwritten: [{ ...essay, status: 'left_page', exitReason: 'student_left_page' }] });
  assert.equal(rows.length, 1); assert.equal(rows[0].attempts.length, 1); assert.deepEqual(rows[0].receiptKeys, ['results:r1:10000']);
});

test('review, homework and unclassified essays are distinct, with no invented deadline', () => {
  const rows = inbox({ ...options, quickResults: [{ ...result, id: 'review', materialId: 'm1' }], materials: [{ ...scope, id: 'm1', type: 'quick_quiz', title: 'Ôn tập' }],
    handwritten: [{ ...essay, id: 'manual', quizId: null }, { ...essay, id: 'homework', quizId: 'home', assignmentType: 'homework' }] });
  assert.deepEqual(new Set(rows.map(r => r.kind)), new Set(['review', 'essay', 'homework']));
  assert.equal(rows.find(r => r.kind === 'essay').title, 'Bài tự luận chưa phân loại');
  assert.ok(rows.every(r => !r.dueAt && !r.late && !r.canGrade));
  assert.equal(submissionKind({}, { scoreTarget: { scoreIndex: 5 } }), 'exam');
  assert.equal(submissionKind({}, { title: 'Bài về nhà tuần 1' }), 'homework');
  assert.equal(inbox({...options,handwritten:[{...essay,aiStatus:'graded',aiAssessment:'A+'}]})[0].status,'Chờ duyệt');
  assert.equal(inbox({...options,handwritten:[{...essay,aiStatus:'grading'}]})[0].status,'AI đang chấm');
  assert.equal(submissionTime({ seconds: 10 }), 10000); assert.equal(submissionTime('2026-10-23T10:00:00Z'), Date.parse('2026-10-23T10:00:00Z'));
  assert.equal(submissionTime('unknown'), 0);
  assert.notEqual(submissionSeenStorageKey(profile, schoolYear), submissionSeenStorageKey({ ...profile, id: 'other' }, schoolYear));
});
