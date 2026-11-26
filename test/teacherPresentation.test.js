import test from 'node:test';
import assert from 'node:assert/strict';
import { sortTeachingSubjects, teacherClassLabel } from '../src/utils/teacherPresentation.js';

test('teaching subjects prioritize core subjects without changing the assigned set', () => {
  const subjects = ['HĐTT', 'Công nghệ', 'Ngữ Văn', 'Toán', 'Tiếng Anh'];
  assert.deepEqual(sortTeachingSubjects(subjects), ['Toán', 'Ngữ Văn', 'Tiếng Anh', 'Công nghệ', 'HĐTT']);
  assert.equal(subjects[0], 'HĐTT');
});
test('teacher class labels match the account campus and do not invent an unknown campus class', () => {
  assert.equal(teacherClassLabel({ schoolCode: 'NAN' }, '6'), 'Lớp 6A');
  assert.equal(teacherClassLabel({ schoolCode: 'TQK' }, '8'), 'Lớp 8B');
  assert.equal(teacherClassLabel({ schoolCode: 'UNKNOWN' }, '9'), 'Khối 9');
});
