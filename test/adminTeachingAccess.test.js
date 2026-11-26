import test from 'node:test';
import assert from 'node:assert/strict';
import { canUseAdminTeaching, createAdminTeachingProfile, ADMIN_TEACHING_GRADES } from '../src/utils/adminTeachingAccess.js';
import { teacherHasContentScope } from '../src/utils/teacherAccess.js';
import { buildLearningMaterialRows } from '../src/utils/learningMaterialStats.js';
import { buildTeacherQuizManagement } from '../src/utils/teacherQuizManagement.js';

test('only a full authenticated admin can enter teacher support', () => {
  const valid = { isAdmin: true, accessScope: 'full', sessionToken: 'test-token', uid: 'admin-1', scoped: true, identity: { role: 'admin' } };
  assert.equal(canUseAdminTeaching(valid), true);
  for (const change of [{ isAdmin: false }, { accessScope: 'thd' }, { sessionToken: '' }, { uid: '' }, { identity: null }, { identity: { role: 'teacher' } }, { identity: { role: 'thd' } }, { identity: { role: 'student' } }]) {
    assert.equal(canUseAdminTeaching({ ...valid, ...change }), false);
  }
  assert.equal(canUseAdminTeaching({ ...valid, scoped: false, identity: null }), true, 'legacy auth still requires the full admin session');
});

test('admin UI covers all supported grades and subjects without mixing schools or changing real teacher scopes', () => {
  for (const schoolCode of ['NAN', 'TQK']) {
    const profile = createAdminTeachingProfile({ schoolCode, uid: 'admin-1' });
    assert.deepEqual(profile.grades, ADMIN_TEACHING_GRADES);
    for (const grade of profile.grades) for (const subject of profile.subjectsByGrade[grade]) assert.equal(teacherHasContentScope(profile, { schoolCode, grade, subject }), true);
    assert.equal(teacherHasContentScope(profile, { schoolCode: schoolCode === 'NAN' ? 'TQK' : 'NAN', grade: '9', subject: 'Toán' }), false);
    assert.equal(teacherHasContentScope(profile, { schoolCode, grade: '1', subject: 'Khoa học' }), false);
    assert.equal(teacherHasContentScope(profile, { schoolCode, grade: '4', subject: 'Khoa học' }), true);
    assert.ok(profile.id.startsWith('admin:admin-1:'), 'drafts belong to the admin, not a teacher account');
  }
  assert.equal(createAdminTeachingProfile({ schoolCode: 'UNKNOWN', uid: 'admin-1' }), null);
  assert.equal(createAdminTeachingProfile({ schoolCode: 'NAN', uid: '' }), null);
  const realTeacher = { role: 'teacher', schoolCode: 'NAN', grades: ['6'], subjects: ['Toán'] };
  assert.equal(teacherHasContentScope(realTeacher, { schoolCode: 'NAN', grade: '9', subject: 'Toán' }), false);
  assert.equal(teacherHasContentScope(realTeacher, { schoolCode: 'NAN', grade: '6', subject: 'Ngữ Văn' }), false);
});

test('admin material and quiz trackers show only the selected campus and valid grade subjects', () => {
  const profile = createAdminTeachingProfile({ schoolCode: 'TQK', uid: 'admin-1' });
  const notes = [
    { id: 'nan', schoolCode: 'NAN', grade: '9', subject: 'Toán', lesson: '1', content: 'NAN' },
    { id: 'tqk', schoolCode: 'TQK', grade: '9', subject: 'Toán', lesson: '1', content: 'TQK' },
    { id: 'legacy', grade: '9', subject: 'Toán', lesson: '1', content: 'Old NAN' }
  ];
  const rows = buildLearningMaterialRows({ notes, schoolYear: '2026-2027', schoolCode: 'TQK', teacherProfile: profile,
    grades: profile.grades, subjects: profile.subjects, seedEmpty: true });
  assert.equal(rows.flatMap(row => row.weeks.flatMap(week => week.notes)).length, 1);
  assert.equal(rows.find(row => row.grade === '1' && row.subject === 'Khoa học'), undefined);
  assert.deepEqual(buildTeacherQuizManagement({ profile, quizzes: notes, schoolYear: '2026-2027' }).map(quiz => quiz.id), ['tqk']);
});
