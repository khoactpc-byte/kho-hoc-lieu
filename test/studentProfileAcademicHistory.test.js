import test from 'node:test';
import assert from 'node:assert/strict';
import { readStudentProfileAcademicHistory } from '../src/utils/studentProfileAcademicHistory.js';
import { studentAcademicQuery, readStudentAcademicProjection } from '../src/services/studentAcademicProjection.js';
import { QUICK_SCORE_SUBJECTS, SCOREBOOK_SOURCE_FILE } from '../src/config/scorebookDomain.js';
import { studentEditKey } from '../src/utils/studentScoreKeys.js';
import { createDataService } from '../netlify/lib/serverData.mjs';
import { memoryStore } from './helpers/memoryStore.js';

const old = { id: 'old', accessCode: 'HS001', studentKey: 'person-1', schoolCode: 'NAN', schoolYear: '2025-2026', className: '6A', entryGrade: '6', enrollmentYear: '2025-2026' };
const student = { ...old, id: 'now', previousStudentId: 'old', schoolYear: '2026-2027', className: '7A', hocLucLop6: 'Đạt' };
const book = (record, value = '5') => ({ id: `book-${record.id}`, schoolYear: record.schoolYear, schoolCode: record.schoolCode, grade: record.className[0], sourceFile: SCOREBOOK_SOURCE_FILE,
  edits: Object.fromEntries(QUICK_SCORE_SUBJECTS.map(subject => [`custom:${studentEditKey(`hkiiScore:${subject.pageIndex}:r0:s7`, record)}`, value])) });

test('student profile reads its full-year academic and conduct results from the same source as the scorebook', async () => {
  const queries = [];
  const result = await readStudentProfileAcademicHistory({ student, records: [old, student], currentSchoolYear: student.schoolYear, read: async query => {
    queries.push(query);
    return query.collection === 'scorebooks' && query.filters.schoolYear === old.schoolYear ? [book(old)] : [];
  } });
  assert.equal(result.rows[0].academic, 'Đạt'); assert.equal(result.rows[0].conduct, 'Tốt');
  assert.equal(result.rows[1].conduct, '', 'a partial current year has no annual conduct result');
  assert.equal(result.rows[2].conduct, '', 'future projection cannot borrow last year results');
  assert.equal(queries.some(query => query.filters.schoolYear > student.schoolYear), false);
  for (const query of queries) {
    assert.equal(query.filters.schoolCode, 'NAN');
    for (const path of query.fields) {
      if (path[0] === 'edits') { assert.match(path[1], /:uperson-1:/); assert.doesNotMatch(path[1], /:r\d+:/); }
      if (path[0] === 'records') assert.ok(['old', 'now', 'HS001', 'person-1'].includes(path[1]));
    }
  }
});

test('academic history preserves separate repeat years, attendance corrections and campus boundaries', async () => {
  const repeated = { ...student, className: '6B' };
  const attendance = Array.from({ length: 20 }, (_, index) => ({ id: `day-${index}`, schoolYear: old.schoolYear, schoolCode: 'NAN', className: '6A',
    date: `2025-09-${String(index + 1).padStart(2, '0')}`, records: { old: { studentId: 'old', status: 'CP', updatedAt: 1 } } }));
  attendance.push({ ...attendance[0], id: 'correction', records: { old: { studentId: 'old', status: '', updatedAt: 2 } } });
  const result = await readStudentProfileAcademicHistory({ student: repeated, records: [old, repeated], currentSchoolYear: repeated.schoolYear, read: async query => {
    if (query.collection === 'scorebooks') return [query.filters.schoolYear === old.schoolYear ? book(old) : book(repeated, '8.5')];
    return query.filters.schoolYear === old.schoolYear ? attendance : [];
  } });
  assert.equal(result.rows[0].academic, 'Đạt'); assert.equal(result.rows[0].conduct, 'Tốt');
  assert.equal(result.rows[1].academic, 'Tốt'); assert.equal(result.rows[1].conduct, 'Tốt');
  await assert.rejects(readStudentProfileAcademicHistory({ student, records: [old], currentSchoolYear: student.schoolYear, read: async query => {
    if (query.collection === 'class_attendance') throw new Error('Chưa tải được điểm danh');
    return [book(old)];
  } }), /Chưa tải được điểm danh/, 'failed attendance must not become zero absences and Tốt');
});

test('projected Firestore query escapes map keys and only asks for specified cells', async () => {
  const query = { collection: 'scorebooks', filters: { schoolYear: '2025-2026', schoolCode: 'NAN' }, fields: [['schoolYear'], ['edits', 'custom:hkiiScore:0:uperson-1:s7']], limit: 50 };
  const payload = studentAcademicQuery(query);
  assert.deepEqual(payload.structuredQuery.select.fields, [{ fieldPath: '`schoolYear`' }, { fieldPath: '`edits`.`custom:hkiiScore:0:uperson-1:s7`' }]);
  let received;
  const rows = await readStudentAcademicProjection({ projectId: 'project', appId: 'app', token: 'fixture', query, fetcher: async (_url, options) => {
    received = JSON.parse(options.body);
    return { ok: true, json: async () => [{ document: { name: 'projects/project/databases/(default)/documents/scorebooks/book', fields: { schoolYear: { stringValue: '2025-2026' }, edits: { mapValue: { fields: { 'custom:hkiiScore:0:uperson-1:s7': { stringValue: '5' } } } } } } }] };
  } });
  assert.deepEqual(received, payload); assert.equal(rows[0].edits['custom:hkiiScore:0:uperson-1:s7'], '5');
  await assert.rejects(readStudentAcademicProjection({ projectId: 'project', appId: 'app', token: 'fixture', query, fetcher: async () => ({ ok: false }) }), /Chưa tải được/);
});

test('private history API ignores a requested different student and returns only the authenticated pupil summary', async () => {
  const store = memoryStore(), root = 'artifacts/fixture/public/data';
  store.put(`${root}/students/old`, old); store.put(`${root}/students/now`, student);
  store.put(`${root}/students/other`, { ...old, id: 'other', accessCode: 'OTHER', studentKey: 'person-2' });
  store.put(`${root}/scorebooks/old`, { ...book(old), edits: { ...book(old).edits, 'custom:hkiiScore:0:uperson-2:s7': '9.5' } });
  const service = createDataService({ store, appId: 'fixture' });
  const actor = { role: 'student', studentId: 'now', studentIds: ['now', 'old'], accessCode: student.accessCode, schoolCode: student.schoolCode, schoolYear: student.schoolYear };
  const result = await service.studentProfileHistory(actor, { studentId: 'other' });
  assert.equal(result.rows[0].conduct, 'Tốt');
  assert.equal(JSON.stringify(result).includes('person-2'), false); assert.equal(JSON.stringify(result).includes('edits'), false);
  assert.equal(store.commits, 0, 'opening history never modifies academic results or the original profile');
  await assert.rejects(service.studentProfileHistory({ ...actor, accessCode: 'OTHER' }), /Hồ sơ đã thay đổi/);
  await assert.rejects(service.studentProfileHistory({ ...actor, role: 'teacher' }), /chính học sinh/);
});
