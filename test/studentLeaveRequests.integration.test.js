import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { createDataService } from '../netlify/lib/serverData.mjs';
import { memoryStore } from './helpers/memoryStore.js';
import { processRecords } from '../src/utils/bulkOperations.js';
import { leaveRequestId } from '../src/utils/studentLeaveRequests.js';

const year = '2026-2027', date = '2026-10-14', rootPath = 'artifacts/leave-ui/public/data';
const pupil = { id: 'an', fullName: 'Nguyễn Văn An', accessCode: 'HS00001', schoolYear: year, schoolCode: 'NAN', className: '7A' };
async function setup(students = [pupil]) {
  const directory = await mkdtemp(resolve('node_modules/.leave-ui-test-'));
  const browser = new JSDOM('<div id="root"></div>', { url: 'http://localhost' }).window;
  const previous = { window: globalThis.window, document: globalThis.document, act: globalThis.IS_REACT_ACT_ENVIRONMENT };
  Object.assign(globalThis, { window: browser, document: browser.document, IS_REACT_ACT_ENVIRONMENT: true });
  const store = memoryStore(), listeners = [], reviewed = [], failOnce = new Set();
  store.put(`${rootPath}/settings/global`, { schoolYear: year });
  students.forEach(student => store.put(`${rootPath}/students/${student.id}`, student));
  const service = createDataService({ store, appId: 'leave-ui' });
  const studentActor = student => ({ role: 'student', uid: 'student-user', studentId: student.id, schoolYear: year, schoolCode: student.schoolCode, accessCode: student.accessCode });
  const rows = () => store.dump().filter(([path]) => path.includes('/student_leave_requests/')).map(([path, value]) => ({ ...value, id: path.split('/').at(-1) }));
  const emit = () => listeners.filter(item => !item.closed).forEach(item => item.next(rows().filter(request => item.context.role === 'admin' || request.studentId === item.context.studentId)));
  globalThis.__leaveUITest = {
    subscribe(context, next) { const listener = { context, next, closed: false }; listeners.push(listener); emit(); return () => { listener.closed = true; }; },
    async submit(student, payload) { const result = await service.submitLeaveRequest(studentActor(student), payload); emit(); return result; },
    review: (targets, decision, onProgress) => processRecords(targets, async request => {
      reviewed.push(request.id);
      if (failOnce.delete(request.id)) throw new Error('Mất kết nối tạm thời');
      const result = await service.reviewLeaveRequest({ role: 'admin', uid: 'admin-user' }, { requestId: request.id, expectedVersion: request.version, decision });
      emit(); return result;
    }, onProgress)
  };
  let root;
  try {
    const outfile = join(directory, 'leave.mjs');
    await build({ stdin: { contents: "export {default as Student} from './src/components/StudentLeaveRequestsButton.jsx'; export {default as Admin} from './src/components/AdminLeaveRequestsButton.jsx';", resolveDir: resolve('.') }, outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'leave-fixture', setup(builder) {
        builder.onResolve({ filter: /services\/studentLeaveRequests$/ }, args => ({ path: args.path, namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const subscribeLeaveRequests=globalThis.__leaveUITest.subscribe,submitLeaveRequest=globalThis.__leaveUITest.submit,reviewLeaveRequests=globalThis.__leaveUITest.review;', loader: 'js' }));
      } }] });
    const { Student, Admin } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client');
    root = createRoot(browser.document.getElementById('root'));
    await act(async () => root.render(React.createElement(React.Fragment, null,
      React.createElement(Student, { student: pupil, currentSchoolYear: year }),
      React.createElement(Admin, { schoolYear: year, students, anchorDate: date, reportMode: 'week' }))));
    const body = browser.document;
    return { body, browser, service, store, rows, reviewed, failOnce, studentActor, emit,
      click: element => act(async () => element.click()),
      input: (element, value) => act(async () => {
        const prototype = element.tagName === 'TEXTAREA' ? browser.HTMLTextAreaElement.prototype : browser.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
        element.dispatchEvent(new browser.Event('input', { bubbles: true })); element.dispatchEvent(new browser.Event('change', { bubbles: true }));
      }),
      select: (element, value) => act(async () => { element.value = value; element.dispatchEvent(new browser.Event('change', { bubbles: true })); }),
      seed: async (student, days) => { await act(async () => { await service.submitLeaveRequest(studentActor(student), { dates: days, reason: 'Lý do xin nghỉ mẫu' }); emit(); }); },
      async dispose() { await act(async () => root.unmount()); browser.close(); Object.assign(globalThis, { window: previous.window, document: previous.document, IS_REACT_ACT_ENVIRONMENT: previous.act }); delete globalThis.__leaveUITest; await rm(directory, { recursive: true, force: true }); }
    };
  } catch (error) {
    if (root) await act(async () => root.unmount()); browser.close(); Object.assign(globalThis, { window: previous.window, document: previous.document, IS_REACT_ACT_ENVIRONMENT: previous.act }); delete globalThis.__leaveUITest; await rm(directory, { recursive: true, force: true }); throw error;
  }
}

test('pupil sends a leave request, admin approves that day and the pupil sees approved CP', async () => {
  const f = await setup();
  try {
    const button = name => [...f.body.querySelectorAll('button')].find(element => element.getAttribute('aria-label') === name || element.textContent.trim() === name);
    await f.click(button('Xin phép nghỉ học'));
    await f.input(f.body.querySelector('[aria-label="Xin nghỉ từ ngày"]'), date);
    await f.input(f.body.querySelector('[aria-label="Xin nghỉ đến ngày"]'), date);
    await f.input(f.body.querySelector('textarea'), 'Em bị sốt, xin phép nghỉ một ngày.');
    await f.click(button('Gửi đơn xin nghỉ'));
    assert.match(f.body.querySelector('[role="status"]').textContent, /Đã gửi đơn cho 1 ngày học/);
    assert.equal(f.rows().length, 1); assert.equal(f.rows()[0].status, 'pending');
    assert.equal(f.store.dump().filter(([path]) => path.includes('/class_attendance/')).length, 0, 'submitting alone must not grant CP');
    assert.ok(button('Gửi đơn xin nghỉ').closest('.student-profile-header'), 'submit is kept above bottom hosting badges');
    await f.click(button('Đóng xin nghỉ học'));
    await f.click(button('Danh sách xin nghỉ học'));
    await f.select(f.body.querySelector('[aria-label="Khoảng duyệt xin nghỉ"]'), 'day');
    await f.click(button('Đồng ý tất cả ngày này (1)'));
    assert.equal(f.rows()[0].status, 'approved');
    assert.equal(f.store.dump().find(([path]) => path.includes('/class_attendance/'))[1].records.an.status, 'CP');
    await f.click(button('Đóng danh sách xin nghỉ'));
    await f.click(button('Xin phép nghỉ học'));
    assert.match(f.body.querySelector('[aria-label="Đơn xin nghỉ của em"]').textContent, /Đã đồng ý · Có phép/);
  } finally { await f.dispose(); }
});

test('weekly approval affects only that week and retries only failed requests', async () => {
  const students = [pupil, { ...pupil, id: 'binh', accessCode: 'HS00002', fullName: 'Trần Thị Bình' }, { ...pupil, id: 'chi', accessCode: 'HS00003', fullName: 'Lê Văn Chi' }];
  const f = await setup(students);
  try {
    for (const student of students) await f.seed(student, [date]);
    await f.seed(pupil, ['2026-10-19']);
    const ids = students.map(student => leaveRequestId({ ...student, studentId: student.id, date }));
    f.failOnce.add(ids[1]);
    const button = name => [...f.body.querySelectorAll('button')].find(element => element.getAttribute('aria-label') === name || element.textContent.trim() === name);
    await f.click(button('Danh sách xin nghỉ học'));
    assert.equal(f.body.querySelectorAll('[role="dialog"] article').length, 3);
    await f.click(button('Đồng ý tất cả tuần này (3)'));
    assert.match(f.body.querySelector('[role="status"]').textContent, /Đã đồng ý 2 đơn/);
    assert.match(f.body.querySelector('[role="status"]').textContent, /Còn 1 đơn chưa xử lý/);
    assert.equal(f.rows().find(item => item.date === '2026-10-19').status, 'pending');
    await f.click(button('Thử lại riêng 1 đơn'));
    assert.equal(f.rows().filter(item => item.date === date && item.status === 'approved').length, 3);
    assert.deepEqual(ids.map(id => f.reviewed.filter(item => item === id).length), [1, 2, 1]);
    await f.select(f.body.querySelector('[aria-label="Khoảng duyệt xin nghỉ"]'), 'all');
    assert.equal(f.body.querySelectorAll('[role="dialog"] article').length, 1);
    assert.equal([...f.body.querySelectorAll('button')].some(element => element.textContent.includes('Đồng ý tất cả')), false, 'all-year view cannot accidentally approve a whole year');
  } finally { await f.dispose(); }
});
