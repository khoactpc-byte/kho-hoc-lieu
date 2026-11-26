import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHistoricalStudentPlan, historicalStudentRecord, historicalRosterForYear } from '../src/utils/historicalStudents.js';
import { studentEditKey } from '../src/utils/studentScoreKeys.js';
import { transcriptClassForYear } from '../src/utils/scorebookClasses.js';

const student = { id: 'current', studentKey: 'person-an', accessCode: 'HS22901', fullName: 'Nguyễn An',
  schoolCode: 'NAN', className: '9A', grade: '9', entryGrade: '6', enrollmentYear: '2022-2023', schoolYear: '2025-2026',
  hocLucLop9: 'Tốt', promotion: { sourceSchoolYear: '2024-2025', sourceClassName: '8A', outcome: 'promote' } };

test('backward roster uses admission, stable scores and separate annual profiles', () => {
  const original = structuredClone(student);
  const [eight] = historicalRosterForYear([student], '2024-2025');
  const [seven] = historicalRosterForYear([student], '2023-2024');
  assert.equal(eight.className, '8A'); assert.equal(seven.className, '7A');
  assert.equal(seven.schoolYear, '2023-2024'); assert.equal(seven.hocLucLop9, undefined);
  assert.equal(seven.promotion, undefined); assert.equal(seven.previousStudentId, undefined);
  assert.notEqual(eight.id, seven.id); assert.notEqual(eight.id, student.id);
  assert.equal(studentEditKey('custom:hkiScore:0:r0:s0', eight), studentEditKey('custom:hkiScore:0:r0:s0', student));
  assert.equal(transcriptClassForYear({ student, records: [student], schoolYear: '2023-2024' }), '7A');
  assert.deepEqual(student, original);
});

test('actual old records override inference; repeat history is respected and missing years are blocked', () => {
  const old = { ...student, id: 'actual', schoolYear: '2024-2025', className: '7B' };
  assert.deepEqual(historicalRosterForYear([old, student], '2024-2025'), [old]);
  const repeat = { ...student, classHistory: { '2023-2024': '7A', '2024-2025': '7A' }, promotion: undefined };
  assert.equal(historicalRosterForYear([repeat], '2024-2025')[0].className, '7A');
  const conflict = { ...student, classHistory: { '2023-2024': '6A' }, promotion: undefined };
  assert.equal(buildHistoricalStudentPlan([conflict], '2024-2025')[0].status, 'blocked');
  const diagnosis = buildHistoricalStudentPlan([conflict], '2024-2025')[0];
  assert.equal(diagnosis.reasonCode, 'progression_conflict');
  assert.ok(diagnosis.details.some(detail => detail.includes('khối 7')));
  assert.ok(diagnosis.details.some(detail => detail.includes('khối 8')));
  assert.match(diagnosis.nextStep, /Chưa đủ căn cứ kết luận/);
  assert.equal(historicalRosterForYear([conflict], '2024-2025').length, 0);
});

test('never include students before admission, with missing evidence, across campus transfers or after dropout', () => {
  assert.equal(historicalRosterForYear([{ ...student, enrollmentYear: '2025-2026', entryGrade: '9' }], '2024-2025').length, 0);
  assert.equal(buildHistoricalStudentPlan([{ ...student, enrollmentYear: '' }], '2024-2025')[0].status, 'blocked');
  assert.equal(buildHistoricalStudentPlan([{ ...student, schoolCode: '' }], '2024-2025')[0].status, 'blocked');
  const transfer = { ...student, id: 'transfer', schoolYear: '2026-2027', schoolCode: 'TQK', className: '9B' };
  assert.equal(buildHistoricalStudentPlan([student, transfer], '2024-2025')[0].status, 'blocked');
  const dropped = { ...student, status: 'dropped', dropoutYear: '2023-2024' };
  assert.equal(buildHistoricalStudentPlan([dropped], '2024-2025')[0].status, 'blocked');
  assert.equal(historicalRosterForYear([student], '2026-2027').length, 0, 'this feature cannot invent promotions');
  assert.throws(() => historicalStudentRecord({ source: student, status: 'blocked' }), /chưa đủ căn cứ/);
});

test('do not deduplicate namesakes or substitute a yearless current record for a past roster', () => {
  const other = { ...student, id: 'other', studentKey: 'person-b', accessCode: 'HS22902' };
  assert.equal(historicalRosterForYear([student, other], '2024-2025').length, 2);
  assert.equal(historicalRosterForYear([{ ...student, schoolYear: '' }], '2024-2025').length, 0);
});
