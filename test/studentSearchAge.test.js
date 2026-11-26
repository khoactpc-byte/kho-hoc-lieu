import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesStudentSearch, studentSearchAge, studentSearchFromForm, studentSearchFormDraft,
  STUDENT_SEARCH_AGE_OPTIONS, STUDENT_SEARCH_OVER_21, STUDENT_SEARCH_MISSING, studentSearchRuleError } from '../src/utils/studentSearch.js';

const fields = [{ key: 'age', type: 'number' }, { key: 'className' }];
const getValue = schoolYear => (student, field) => field.key === 'age' ? studentSearchAge(student.birthDate, schoolYear) : student[field.key];

test('school-year age uses the starting year and validated birth dates, independent of birthday and record year', () => {
  assert.equal(studentSearchAge('31/12/2010', '2026-2027'), 16);
  assert.equal(studentSearchAge('2010-01-01', '2026-2027'), 16);
  assert.equal(studentSearchAge('2010-06-15T00:00:00Z', '2027-2028'), 17);
  assert.equal(studentSearchAge('2020-09-30', '2026-2027'), 6);
  for (const date of ['', '31/02/2010', '2010', '2027-01-01', 'invalid']) assert.equal(studentSearchAge(date, '2026-2027'), '');
  assert.equal(studentSearchAge('2010-01-01', ''), '');
  const search = studentSearchFromForm({ age: '16' }, fields);
  assert.equal(matchesStudentSearch({ birthDate: '2010-12-31', schoolYear: '2020-2021' }, search, fields, getValue('2026-2027')), true);
  assert.equal(matchesStudentSearch({ birthDate: '2010-12-31', schoolYear: '2020-2021' }, search, fields, getValue('2027-2028')), false);
});

test('every age 6 through 21 is selectable and over 21 means 22 or older', () => {
  for (let age = 6; age <= 21; age++) {
    assert.ok(STUDENT_SEARCH_AGE_OPTIONS.some(option => option.value === String(age) && option.label === `${age} tuổi`));
    const search = studentSearchFromForm({ age: String(age) }, fields);
    assert.equal(matchesStudentSearch({ birthDate: `${2026 - age}-12-31` }, search, fields, getValue('2026-2027')), true);
    assert.equal(matchesStudentSearch({ birthDate: `${2025 - age}-12-31` }, search, fields, getValue('2026-2027')), false);
    assert.deepEqual(studentSearchFormDraft(search), { age: String(age) });
  }
  const search = studentSearchFromForm({ age: STUDENT_SEARCH_OVER_21 }, fields);
  assert.deepEqual(search.rules, [{ field: 'age', operator: 'gte', value: '22' }]);
  for (const [date, expected] of [['2005-01-01', false], ['2004-12-31', true], ['1980-01-01', true], ['', false], ['31/02/1980', false]]) {
    assert.equal(matchesStudentSearch({ birthDate: date }, search, fields, getValue('2026-2027')), expected);
  }
  assert.deepEqual(studentSearchFormDraft(search), { age: STUDENT_SEARCH_OVER_21 });
  assert.deepEqual(studentSearchFromForm(studentSearchFormDraft(search), fields), search);
});

test('age combines with class and missing dates are filterable without becoming zero', () => {
  const search = studentSearchFromForm({ age: '16', className: '9A' }, fields);
  assert.equal(matchesStudentSearch({ birthDate: '2010-01-01', className: '9A' }, search, fields, getValue('2026-2027')), true);
  assert.equal(matchesStudentSearch({ birthDate: '2010-01-01', className: '9B' }, search, fields, getValue('2026-2027')), false);
  const missing = studentSearchFromForm({ age: STUDENT_SEARCH_MISSING }, fields);
  assert.equal(matchesStudentSearch({}, missing, fields, getValue('2026-2027')), true);
  assert.equal(matchesStudentSearch({ birthDate: '2010-01-01' }, missing, fields, getValue('2026-2027')), false);
  assert.deepEqual(studentSearchFromForm({}, fields).rules, []);
});

test('multiple ages match any selected age or over-21 group, and still combine with class', () => {
  const ages = ['6', '8', STUDENT_SEARCH_OVER_21];
  const search = studentSearchFromForm({ age: ages, className: '9A' }, fields);
  assert.deepEqual(search.rules[0], { field: 'age', operator: 'in', value: ages });
  for (const [birthDate, expected] of [['2020-12-31', true], ['2018-01-01', true], ['2019-01-01', false], ['2005-01-01', false], ['2004-12-31', true], ['1980-01-01', true], ['', false]]) {
    assert.equal(matchesStudentSearch({ birthDate, className: '9A' }, search, fields, getValue('2026-2027')), expected);
  }
  assert.equal(matchesStudentSearch({ birthDate: '2018-01-01', className: '9B' }, search, fields, getValue('2026-2027')), false);
  assert.deepEqual(studentSearchFromForm(studentSearchFormDraft(search), fields), search);
  const includeMissing = studentSearchFromForm({ age: ['6', STUDENT_SEARCH_MISSING] }, fields);
  assert.equal(matchesStudentSearch({}, includeMissing, fields, getValue('2026-2027')), true);
  assert.deepEqual(studentSearchFromForm({ age: [] }, fields).rules, [], 'clearing every checkbox removes the age condition');
  assert.deepEqual(studentSearchFromForm({ age: ['6', '6'] }, fields).rules, [{ field: 'age', operator: 'equals', value: '6' }]);
  assert.ok(studentSearchRuleError({ field: 'age', operator: 'in', value: ['6', 'garbage'] }, fields));
  assert.ok(studentSearchRuleError({ field: 'age', operator: 'in', value: '6' }, fields));
});
