import test from 'node:test';
import assert from 'node:assert/strict';
import { displaySchoolClass, scorebookRosterClassLabel, transcriptClassForYear } from '../src/utils/scorebookClasses.js';

test('scorebook covers use actual roster classes and never manufacture PC from a grade', () => {
  assert.equal(displaySchoolClass('Lớp 6a'), '6A'); assert.equal(displaySchoolClass('6PC'), '6PC');
  assert.equal(displaySchoolClass('6'), '');
  assert.equal(scorebookRosterClassLabel([{ className: '6A' }, { className: '6A' }], '6'), 'LỚP 6A');
  assert.equal(scorebookRosterClassLabel([{ className: '6B' }], '6'), 'LỚP 6B');
  assert.equal(scorebookRosterClassLabel([{ className: '6C' }, { className: '6A' }], '6'), 'LỚP 6A, 6C');
  assert.equal(scorebookRosterClassLabel([], '6'), 'KHỐI 6');
});

test('transcript prints each historical class from linked yearly records, history or promotion without borrowing a namesake', () => {
  const student = { id: 'new', previousStudentId: 'old', accessCode: 'HS01', fullName: 'Nguyễn Văn An', schoolYear: '2026-2027', className: '7B',
    classHistory: { '2025-2026': '6C', '2024-2025': { className: '6A' } }, promotion: { sourceSchoolYear: '2023-2024', sourceClassName: '6B' } };
  const records = [{ id: 'old', accessCode: 'HS01', schoolYear: '2025-2026', className: '6A' },
    { id: 'namesake', fullName: student.fullName, schoolYear: '2022-2023', className: '6C' }];
  const resolve = schoolYear => transcriptClassForYear({ student, records, schoolYear, currentSchoolYear: '2026-2027' });
  assert.equal(resolve('2026-2027'), '7B'); assert.equal(resolve('25-26'), '6A');
  assert.equal(resolve('2024-2025'), '6A'); assert.equal(resolve('2023-2024'), '6B');
  assert.equal(resolve('2022-2023'), '—'); assert.equal(resolve('2027-2028'), '—');
  assert.equal(transcriptClassForYear({ student: { className: '9B' }, schoolYear: '2026-2027', currentSchoolYear: '2026-2027' }), '9B');
});
