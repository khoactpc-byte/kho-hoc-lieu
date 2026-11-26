import test from 'node:test';
import assert from 'node:assert/strict';
import { additionalStudentProfileValues, validIdentityIssueDate, assertStudentIdentityFields } from '../src/utils/studentIdentityFields.js';
import { cleanIntakeChanges } from '../src/utils/profileIntakePolicy.js';

test('profile fields preserve leading zeros and normalize Sheet date strings for the date input', () => {
  const details = additionalStudentProfileValues({ danToc: ' Hoa ', ngayCapCCCD: '20/01/2026', cccdCha: "'000000000001", cccdMe: '012 345 678', anhCuTru: 'https://drive.google.com/file/d/fixture/view' });
  assert.equal(details.ethnicity, 'Hoa'); assert.equal(details.identityIssueDate, '2026-01-20');
  assert.equal(details.fatherIdentityCode, '000000000001'); assert.equal(details.motherIdentityCode, '012345678');
  assert.match(details.residenceDocumentUrl, /fixture/); assert.doesNotThrow(() => assertStudentIdentityFields(details));
  assert.deepEqual(cleanIntakeChanges(details), details);
});
test('profile intake accepts optional fields and rejects impossible dates and malformed parent identifiers', () => {
  assert.doesNotThrow(() => assertStudentIdentityFields({}));
  assert.equal(validIdentityIssueDate('2024-02-29', '2026-10-30'), true);
  for (const value of ['2026-02-29', '2026-02-30', '1899-01-01', '2026-13-01', '2999-01-01']) assert.equal(validIdentityIssueDate(value, '2026-10-30'), false);
  for (const details of [{ fatherIdentityCode: '123' }, { motherIdentityCode: '01234567x' }, { identityIssueDate: '2026-02-30' }]) assert.throws(() => cleanIntakeChanges(details));
  assert.throws(() => cleanIntakeChanges({ fatherIdentityCode: '000000000001', role: 'admin' }));
});
