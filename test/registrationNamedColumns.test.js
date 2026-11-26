import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { REGISTRATION_HEADERS } from './helpers/registrationHeaders.js';
const source = readFileSync(new URL('../apps-script/dang-ky-hoc-sinh/code_dangky.gs', import.meta.url), 'utf8');
function server(headers = REGISTRATION_HEADERS, ethnicityRows = [['STT', 'Dân tộc'], [1, ' Kinh '], [2, 'Hoa'], [3, 'Kinh']]) {
  const rows = [[...headers], Array(headers.length).fill('')];
  const range = (row, column, height = 1, width = 1) => ({
    getValues: () => Array.from({ length: height }, (_, i) => Array.from({ length: width }, (_, j) => rows[row + i - 1]?.[column + j - 1] ?? '')),
    getValue: () => rows[row - 1]?.[column - 1] ?? '',
    setValues(values) { values.forEach((line, i) => line.forEach((value, j) => { rows[row + i - 1] ||= []; rows[row + i - 1][column + j - 1] = value; })); },
    setValue(value) { rows[row - 1] ||= []; rows[row - 1][column - 1] = value; },
    clearContent() { for (let i = 0; i < height; i++) for (let j = 0; j < width; j++) rows[row + i - 1][column + j - 1] = ''; },
    createTextFinder(value) { const finder = { matchEntireCell: () => finder, useRegularExpression: () => finder, findNext: () => rows.slice(row - 1, row + height - 1).find(line => String(line[column - 1]).replace(/^'/, '') === value) || null }; return finder; }
  });
  const metaRows = [];
  let hasMeta = false;
  const meta = { getLastRow: () => metaRows.length,
    getDataRange: () => ({ getValues: () => metaRows.map(row => [...row]) }),
    appendRow: row => metaRows.push([...row]),
    getRange: (row, column = 1) => ({ setValues(values) { values.forEach((line, i) => line.forEach((value, j) => { metaRows[row + i - 1] ||= []; metaRows[row + i - 1][column + j - 1] = value; })); } }) };
  const sheet = { getParent: () => book, getLastRow: () => rows.length, getLastColumn: () => Math.max(...rows.map(row => row.length)), getRange: range,
    getDataRange: () => range(1, 1, rows.length, sheet.getLastColumn()), appendRow: row => rows.push([...row]), deleteRow: row => rows.splice(row - 1, 1) };
  const ethnicities = { getDataRange: () => ({ getValues: () => ethnicityRows }) };
  const book = { getSheetByName: name => name === 'dantoc' ? ethnicities : name === 'Data' ? sheet : name === 'STUDENT_SYNC_STATE' && hasMeta ? meta : null,
    insertSheet(name) { assert.equal(name, 'STUDENT_SYNC_STATE'); hasMeta = true; return meta; } };
  const context = vm.createContext({ SpreadsheetApp: { openById: () => book },
    Utilities: { formatDate: (date, _zone, format) => format === 'yyyy-MM-dd' ? date.toISOString().slice(0, 10) : date.toISOString().slice(0, 10).split('-').reverse().join('/') },
    Session: { getScriptTimeZone: () => 'Asia/Ho_Chi_Minh' },
    ContentService: { MimeType: { JAVASCRIPT: 'js' }, createTextOutput: value => ({ value, setMimeType() { return this; } }) } });
  vm.runInContext(source, context);
  const set = (header, value) => { rows[1][rows[0].indexOf(header)] = value; };
  const get = header => rows[1][rows[0].indexOf(header)];
  const wrapped = () => context.registrationDataSheet_();
  set('Họ và tên', 'HỌC SINH KIỂM THỬ'); set('Ngày sinh', '2014-01-20'); set('Giới tính', 'Nam');
  set('Ma hoc sinh', 'HS00001'); set('Mã định danh', "'000000000001"); set('Số điện thoại', "'0900000000");
  set('Lớp học', '6A'); set('Năm nhập học', '2025-2026'); set('Khối hiện tại', '6'); set('Lớp hiện tại', '6A'); set('Năm học hiện tại', '2026-2027');
  set('Dân tộc', 'Hoa'); set('Ngày cấp', '2026-01-20'); set('CCCD hoặc cmnd cha', "'000000000002"); set('CCCD hoặc CMND mẹ', "'012345678"); set('Link ảnh cư trú', 'https://drive.google.com/file/d/fixture-residence/view');
  set('2025-2026', '6A'); set('2026-2027', '6A');
  return { context, rows, sheet, wrapped, set, get, book, metaRows };
}
test('the supplied reordered columns read all profile details and keep identity leading zeros', () => {
  const { context, rows } = server();
  const record = context.mapStudentSheetRow_(rows[1], 0, rows[0]);
  assert.equal(record.identityCode, '000000000001'); assert.equal(record.phone, '0900000000');
  assert.equal(record.ethnicity, 'Hoa'); assert.equal(record.identityIssueDate, '2026-01-20');
  assert.equal(record.fatherIdentityCode, '000000000002'); assert.equal(record.motherIdentityCode, '012345678');
  assert.match(record.residenceDocumentUrl, /fixture-residence/); assert.equal(record.accessCode, 'HS00001');
  assert.equal(record.currentClassName, '6A'); assert.equal(record.schoolYear, '2026-2027');
});
test('sync writes by header without changing the school header order, enrollment, custom formulas or receipt', () => {
  const headers = [...REGISTRATION_HEADERS, 'Cột riêng'];
  const subject = server(headers), { context, rows, set, get } = subject;
  set('Cột riêng', '=B2'); set('Mã yêu cầu đăng ký', 'existing-receipt');
  const result = JSON.parse(context.syncStudentToSheet_({ accessCode: 'HS00001', fullName: 'HỌC SINH KIỂM THỬ', birthDate: '20/01/2014',
    schoolYear: '2026-2027', schoolCode: 'NAN', schoolName: 'THCS Nguyễn An Ninh', className: '7A', grade: '7', classSuffix: 'A',
    ethnicity: 'Kinh', identityIssueDate: '2026-02-20', fatherIdentityCode: '000000000003', motherIdentityCode: '000000000004', residenceDocumentUrl: 'https://drive.google.com/file/d/fixture-new-residence/view' }).value);
  assert.equal(result.success, true, result.message); assert.deepEqual(rows[0], headers);
  assert.equal(get('Dân tộc'), 'Kinh'); assert.equal(get('Ngày cấp'), '2026-02-20'); assert.equal(get('CCCD hoặc cmnd cha'), "'000000000003");
  assert.equal(get('CCCD hoặc CMND mẹ'), "'000000000004"); assert.match(get('Link ảnh cư trú'), /fixture-new-residence/);
  assert.equal(get('Lớp học'), '6A'); assert.equal(get('Năm nhập học'), '2025-2026'); assert.equal(get('Lớp hiện tại'), '7A');
  assert.equal(get('Cột riêng'), '=B2'); assert.equal(get('Mã yêu cầu đăng ký'), 'existing-receipt');
});
test('dropout and duplicate checks use the actual shifted columns, and do not erase old detail fields', () => {
  const { context, wrapped, rows, get } = server();
  assert.equal(context.hasExistingIdentity_(wrapped(), '000000000001'), true);
  const result = JSON.parse(context.syncStudentToSheet_({ accessCode: 'HS00001', fullName: 'HỌC SINH KIỂM THỬ', schoolYear: '2026-2027', status: 'dropped', dropoutYear: '2026-2027' }).value);
  assert.equal(result.success, true, result.message); assert.equal(rows.length, 2);
  assert.equal(get('Năm bỏ học'), '2026-2027'); assert.equal(get('Lớp hiện tại'), ''); assert.equal(get('Khối hiện tại'), '');
  assert.equal(get('2026-2027'), ''); assert.equal(get('2025-2026'), '6A');
  assert.equal(get('Dân tộc'), 'Hoa'); assert.equal(get('CCCD hoặc cmnd cha'), "'000000000002");
});
test('ethnicities come from the dantoc Sheet and headers are not overwritten by legacy setup', () => {
  const { context, rows, wrapped } = server();
  assert.deepEqual(Array.from(context.getRegistrationEthnicities_().items), ['Kinh', 'Hoa']);
  context.ensureExtraHeaders_(wrapped()); assert.deepEqual(rows[0], REGISTRATION_HEADERS);
});

test('dantoc accepts a header below a title and numeric codes before a headerless name column', () => {
  for (const data of [
    [['Danh sách dân tộc'], ['STT', 'Tên dân tộc'], [1, 'Kinh'], [2, 'Hoa']],
    [[1, 'Kinh'], [2, 'Hoa'], [3, 'Kinh']],
    [['STT', 'DanToc'], [1, 'Kinh'], [2, 'Hoa']]
  ]) assert.deepEqual(Array.from(server(REGISTRATION_HEADERS, data).context.getRegistrationEthnicities_().items), ['Kinh', 'Hoa']);
});

test('explicitly cleared optional details are cleared, while omitted fields stay intact', () => {
  const { context, wrapped, get } = server();
  context.writeRegistrationDetailValues_(wrapped(), 2, { fatherIdentityCode: '', residenceDocumentUrl: '' }, true);
  assert.equal(get('CCCD hoặc cmnd cha'), ''); assert.equal(get('Link ảnh cư trú'), '');
  assert.equal(get('Dân tộc'), 'Hoa'); assert.equal(get('CCCD hoặc CMND mẹ'), "'012345678");
});

test('the Mạ ethnicity is a valid name, and foreign citizenship remains a supplied Sheet option', () => {
  const data = [[1, 'Kinh'], [2, 'Mạ'], [3, 'người nước ngoài']];
  assert.deepEqual(Array.from(server(REGISTRATION_HEADERS, data).context.getRegistrationEthnicities_().items), ['Kinh', 'Mạ', 'người nước ngoài']);
});

test('named-column student sync preserves its parent workbook and enforces durable revisions through the real wrapper', () => {
  const { context, rows, wrapped, book, metaRows, get } = server([...REGISTRATION_HEADERS, 'Cột riêng']);
  const headers = [...rows[0]];
  rows[1][headers.indexOf('Cột riêng')] = '=B2';
  assert.equal(wrapped().getParent(), book);
  const params = { studentRecordId: 'fixture-record', studentKey: 'stable-fixture', syncRevision: 1, syncJobId: 'fixture-job-1',
    accessCode: 'HS00001', fullName: 'HỌC SINH KIỂM THỬ', birthDate: '20/01/2014', schoolYear: '2026-2027', schoolCode: 'NAN', className: '7A', grade: '7' };
  const sync = payload => JSON.parse(context.syncStudentToSheet_(payload).value);
  const first = sync(params);
  assert.equal(first.success, true, first.message); assert.equal(first.mode, 'updated');
  assert.equal(get('Lớp hiện tại'), '7A'); assert.deepEqual(rows[0], headers); assert.equal(get('Cột riêng'), '=B2');
  assert.equal(metaRows.length, 2); assert.equal(metaRows[1][0], params.studentRecordId); assert.equal(metaRows[1][2], 1);
  assert.equal(metaRows[1][3], params.syncJobId); assert.equal(metaRows[1][4], 2);
  const unchanged = JSON.stringify(rows);
  assert.equal(sync(params).mode, 'replayed'); assert.equal(JSON.stringify(rows), unchanged, 'the same durable job does not write a second time');
  const conflicting = sync({ ...params, syncJobId: 'other-job', className: '8A' });
  assert.equal(conflicting.success, false); assert.match(conflicting.message, /đã cũ/); assert.equal(get('Lớp hiện tại'), '7A');
  const next = sync({ ...params, syncRevision: 2, syncJobId: 'fixture-job-2', className: '8A', grade: '8' });
  assert.equal(next.success, true, next.message); assert.equal(get('Lớp hiện tại'), '8A'); assert.equal(metaRows[1][2], 2);
  assert.equal(sync(params).success, false); assert.equal(get('Lớp hiện tại'), '8A');
  assert.equal(sync({ ...params, studentRecordId: 'old-year', schoolYear: '2025-2026' }).success, false);
  assert.equal(get('Lớp hiện tại'), '8A'); assert.equal(metaRows.length, 2);
});
