import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { LEGACY_REGISTRATION_HEADERS, REGISTRATION_HEADERS } from './helpers/registrationHeaders.js';

const source = readFileSync(new URL('../apps-script/code_hoclieu.gs', import.meta.url), 'utf8');
function fixture(headers = REGISTRATION_HEADERS) {
  let time = Date.now(), serial = 0;
  const cache = new Map(), rows = [[...headers], Array(headers.length).fill('')];
  const put = (header, value) => { const column = rows[0].indexOf(header); assert.notEqual(column, -1); rows[1][column] = value; };
  for (const [header, value] of Object.entries({ 'Họ và tên': 'HỌC SINH KIỂM THỬ', 'Ma hoc sinh': 'HS00001', 'Lớp học': '6A', 'Năm nhập học': '2025-2026', 'Lớp hiện tại': '8B', 'Năm học hiện tại': '2026-2027', 'Mã cơ sở': 'TQK', 'Học lực lớp 7': 'Khá', 'Hạnh kiểm lớp 8': 'Tốt' })) put(header, value);
  const scriptCache = {
    get(key) { const entry = cache.get(key); return entry && entry.until > time ? entry.value : null; },
    put: (key, value, seconds) => cache.set(key, { value, until: time + seconds * 1000 }), remove: key => cache.delete(key)
  };
  const context = vm.createContext({
    Date: class extends Date { static now() { return time; } },
    CacheService: { getScriptCache: () => scriptCache }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: name => name === 'Data' ? { getDataRange: () => ({ getValues: () => rows }) } : null }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
    ContentService: { createTextOutput: value => ({ value, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    Utilities: { getUuid: () => 'fixture-' + ++serial }
  });
  vm.runInContext(source, context); context.requireIdentityBridge_ = () => {};
  return { context, rows, put, cache, scriptCache, advance: ms => { time += ms; }, login: (password = '111111') => JSON.parse(context.createStudentSession_({ accessCode: ' hs00001 ', password }).value) };
}

test('student login reads legacy, new 69-column and reordered Sheets by header and issues the current class/year/campus', () => {
  for (const headers of [LEGACY_REGISTRATION_HEADERS, REGISTRATION_HEADERS, [...REGISTRATION_HEADERS].reverse(), ['Cột riêng', ...REGISTRATION_HEADERS]]) {
    const subject = fixture(headers), before = JSON.stringify(subject.rows);
    const result = subject.login();
    assert.equal(result.status, 'success'); assert.equal(result.studentProfile.accessCode, 'HS00001');
    assert.equal(result.studentProfile.fullName, 'HỌC SINH KIỂM THỬ'); assert.equal(result.studentProfile.className, '8B');
    assert.equal(result.studentProfile.schoolYear, '2026-2027'); assert.equal(result.studentProfile.schoolCode, 'TQK');
    assert.equal(result.studentProfile.accountVersion, 0); assert.equal(JSON.stringify(subject.rows), before, 'login never writes student records');
  }
});
test('correct passwords during missing Sheet data do not consume failed-password attempts, and a repaired record logs in immediately', () => {
  const subject = fixture(); subject.put('Ma hoc sinh', 'HS00002');
  for (let index = 0; index < 12; index++) assert.throws(() => subject.login(), /Không xác thực/);
  assert.equal(subject.scriptCache.get('login-attempt:student:HS00001'), null);
  subject.put('Ma hoc sinh', 'HS00001'); assert.equal(subject.login().status, 'success');
});
test('ten wrong passwords still block login and expire after the existing 15-minute period', () => {
  const subject = fixture();
  for (let index = 0; index < 10; index++) assert.throws(() => subject.login('wrong-fixture'), /không đúng/);
  assert.throws(() => subject.login(), /15 phút/);
  subject.advance(900001); assert.equal(subject.login().status, 'success');
});
test('ambiguous codes, missing headers and dropouts cannot receive a student session', () => {
  const duplicate = fixture(); duplicate.rows.push([...duplicate.rows[1]]); assert.throws(() => duplicate.login(), /bị trùng/);
  const missing = fixture(); missing.rows[0][missing.rows[0].indexOf('Ma hoc sinh')] = 'Cột khác'; assert.throws(() => missing.login(), /thiếu cột Mã học sinh/);
  const dropout = fixture(); dropout.put('Năm bỏ học', '2026-2027'); assert.throws(() => dropout.login(), /Không xác thực/);
});
test('successful credentials with a Sheet error preserve earlier failed-password attempts until a complete login succeeds', () => {
  const subject = fixture();
  for (let index = 0; index < 3; index++) assert.throws(() => subject.login('wrong-fixture'), /không đúng/);
  subject.put('Ma hoc sinh', 'HS00002'); assert.throws(() => subject.login(), /Không xác thực/);
  assert.equal(subject.scriptCache.get('login-attempt:student:HS00001'), '3');
  subject.put('Ma hoc sinh', 'HS00001'); subject.login(); assert.equal(subject.scriptCache.get('login-attempt:student:HS00001'), null);
});
test('remembered login resolves the same new columns and still rejects a dropped student', { skip: !source.includes('function resumeBrowserSession_(') }, () => {
  const { context, put } = fixture(); const data = { rememberIdentity: { role: 'student', accessCode: 'HS00001', accountVersion: 0 } };
  const result = JSON.parse(context.resumeBrowserSession_(data).value);
  assert.equal(result.studentProfile.className, '8B'); assert.equal(result.studentProfile.schoolCode, 'TQK');
  put('Năm bỏ học', '2026-2027'); assert.throws(() => context.resumeBrowserSession_(data), error => error.code === 'AUTH_INVALID');
});
