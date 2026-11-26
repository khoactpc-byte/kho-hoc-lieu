import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeeklyMissingWork, matchesTeacherWeeks } from '../src/utils/teacherWeekWork.js';
const profile = { role: 'teacher', schoolCode: 'NAN', grades: ['6'], subjects: ['Toán'] };
const scope = { schoolCode: 'NAN', schoolYear: '2026-2027', grade: '6', subject: 'Toán', lesson: '1' };
const students = ['HS001','HS002','HS003'].map((accessCode,i) => ({ id:'s'+i, accessCode, fullName:'Học sinh '+i, className:'6A', schoolCode:'NAN', schoolYear:scope.schoolYear }));
test('week defaults and multiple week selection do not include unselected contexts', () => {
  assert.equal(matchesTeacherWeeks(scope, { grade:'6', subject:'Toán', weeks:['1'] }), true);
  assert.equal(matchesTeacherWeeks({ ...scope, lesson:'2' }, { weeks:['1'] }), false);
  assert.equal(matchesTeacherWeeks({ ...scope, lesson:'2' }, { weeks:['1','2'] }), true);
  assert.equal(matchesTeacherWeeks({ ...scope, grade:'7' }, { grade:'6', weeks:['1'] }), false);
});
test('weekly missing list distinguishes no work, partial mixed work, pending AI and unpublished assignments', () => {
  const quiz = { ...scope, id:'q1', isPublished:true, deliveryMode:'auto', quizData:{questions:[{}]}, content:'Phần tự luận' };
  const rows = buildWeeklyMissingWork({ profile, schoolYear:scope.schoolYear, filter:{grade:'6',subject:'Toán',weeks:['1']}, students,
    quizzes:[quiz, { ...quiz, id:'draft', isPublished:false }, { ...quiz, id:'nextweek', lesson:'2' }],
    results:[{ ...scope, quizId:'q1', studentAccessCode:'HS002' }, { ...scope, quizId:'q1', studentAccessCode:'HS003' }],
    handwritten:[{ ...scope, quizId:'q1', studentAccessCode:'HS003', status:'queued', aiStatus:'queued' }, { ...scope, quizId:'q1', studentAccessCode:'HS001', status:'left_page' }], isVisible:q=>q.isPublished });
  assert.equal(rows.length,3); assert.equal(rows[0].status,'Chưa làm'); assert.equal(rows[0].missing.length,2);
  const partial=rows.find(r=>r.student.accessCode==='HS002'); assert.equal(partial.status,'Chưa đủ bài'); assert.match(partial.missing[0],/chưa nộp tự luận/);
  assert.equal(rows.find(r=>r.student.accessCode==='HS003').status,'Đã nộp đủ'); assert.ok(rows.every(r=>r.expected===1));
});
test('unlinked legacy submissions never create work that the teacher did not assign', () => {
  const rows=buildWeeklyMissingWork({profile,schoolYear:scope.schoolYear,filter:{weeks:['1']},students,handwritten:[{...scope,quizId:'legacy',studentAccessCode:'HS001',status:'queued'},{...scope,quizId:'legacy-other',studentAccessCode:'HS002',status:'queued'}]});
  assert.deepEqual(rows,[]);
});

test('optional review questions and drafts do not count as assigned work', () => {
  const base={profile,schoolYear:scope.schoolYear,filter:{weeks:['1']},students,isVisible:q=>q.isPublished===true};
  assert.deepEqual(buildWeeklyMissingWork({...base,quizzes:[{...scope,id:'draft',isPublished:false,deliveryMode:'manual'}],materials:[{...scope,id:'optional',type:'quick_quiz',isPublished:true}]}),[]);
  const rows=buildWeeklyMissingWork({...base,materials:[{...scope,id:'assigned',type:'quick_quiz',isAssigned:true,isPublished:true}]});
  assert.equal(rows.length,3);assert.ok(rows.every(row=>row.expected===1 && row.missing.length===1));
});
