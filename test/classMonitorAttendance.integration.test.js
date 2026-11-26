import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

const leader = { id: 'leader', fullName: 'Nguyễn Văn An', isClassLeader: true, className: '9A', schoolCode: 'NAN', schoolYear: '2026-2027' };
const roster = [leader, { ...leader, id: 'binh', fullName: 'Trần Thị Bình', isClassLeader: false },
  { ...leader, id: 'chi', fullName: 'Lê Văn Chi', isClassLeader: false },
  { ...leader, id: 'other-campus', fullName: 'Sai cơ sở', schoolCode: 'TQK' },
  { ...leader, id: 'other-class', fullName: 'Sai lớp', className: '8A' },
  { ...leader, id: 'old-year', fullName: 'Sai năm', schoolYear: '2025-2026' },
  { ...leader, id: 'dropped', fullName: 'Đã nghỉ', status: 'dropped' }];

async function setup({ scoped = false, currentStudent = leader, loadError = false, mode = 'monitor', students = roster, attendance = [], expandControls = true } = {}) {
  const directory = await mkdtemp(resolve('node_modules/.monitor-test-'));
  const browser = new JSDOM('<div id="root"></div>', { url: 'http://localhost' }).window;
  const previous = { window: globalThis.window, document: globalThis.document, act: globalThis.IS_REACT_ACT_ENVIRONMENT };
  globalThis.window = browser;
  globalThis.document = browser.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const subscriptions = [], writes = [], requests = [], notifications = [], copied = [];
  Object.defineProperty(browser.navigator, 'clipboard', { configurable: true, value: { writeText: async text => { copied.push(text); } } });
  let failLoad = loadError, root;
  const backend = {
    scoped,
    subscribe(source, next, error) {
      const subscription = { source, next, error, closed: false };
      subscriptions.push(subscription);
      if (failLoad) error(new Error('Không tải được danh sách lớp.'));
      else next({ docs: (source.name === 'students' ? students : source.name === 'class_attendance' ? attendance : []).map(({ id, ...data }) => ({ id, data: () => data })) });
      return () => { subscription.closed = true; };
    },
    async request(...args) {
      requests.push(args);
      if (failLoad) throw new Error('Không tải được danh sách lớp.');
      return { students, attendance, timetable: {} };
    },
    save(payload) { return new Promise((resolveWrite, reject) => writes.push({ payload, resolve: resolveWrite, reject })); }
  };
  globalThis.__classMonitorTest = backend;
  try {
    const outfile = join(directory, 'monitor.mjs');
    await build({ entryPoints: ['src/components/ClassOpsManager.jsx'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'monitor-fixture', setup(builder) {
        builder.onResolve({ filter: /^firebase\/firestore$|config\/firebase$|services\/(scopedIdentity|serverQuizClient|attendance|studentLeaveRequests)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => {
          let contents;
          if (args.path === 'firebase/firestore') contents = 'export const collection=(...a)=>({name:a.at(-1)}),doc=collection,where=(...a)=>a,limit=n=>["limit",n],query=(source,...filters)=>({...source,filters}),onSnapshot=globalThis.__classMonitorTest.subscribe;export const getDoc=async()=>({exists:()=>false});export const setDoc=async()=>{throw new Error("Unexpected direct write");};';
          else if (args.path.endsWith('config/firebase')) contents = 'export const appId="fixture",db={};';
          else if (args.path.endsWith('scopedIdentity')) contents = 'export const SCOPED_AUTH_ENABLED=globalThis.__classMonitorTest.scoped;';
          else if (args.path.endsWith('attendance')) contents = 'export const saveAttendanceEntry=globalThis.__classMonitorTest.save;';
          else if (args.path.endsWith('studentLeaveRequests')) contents = 'export const subscribeLeaveRequests=(_context,next)=>{next([]);return()=>{};}; export const reviewLeaveRequests=async()=>{throw new Error("Unexpected leave review");};';
          else contents = 'export const requestPrivateApi=globalThis.__classMonitorTest.request;';
          return { contents, loader: 'js' };
        });
      } }] });
    const Manager = (await import(pathToFileURL(outfile))).default;
    const { createRoot } = await import('react-dom/client');
    root = createRoot(browser.document.getElementById('root'));
    const render = (student, schoolYear = '2026-2027') => act(async () => root.render(React.createElement(Manager, {
      mode, currentSchoolYear: schoolYear, currentStudent: student,
      students: mode === 'admin' ? students : [student], user: { uid: 'monitor-user' }, showNotification: (...args) => notifications.push(args)
    })));
    await render(currentStudent);
    if (mode === 'admin' && expandControls) await act(async () => browser.document.querySelector('[aria-label="Bộ lọc và tùy chọn điểm danh"]').click());
    return { browser, body: browser.document, subscriptions, writes, requests, notifications, copied, render,
      recover: () => { failLoad = false; },
      click: element => act(async () => element.click()),
      async dispose() {
        await act(async () => root.unmount());
        browser.close();
        globalThis.window = previous.window;
        globalThis.document = previous.document;
        globalThis.IS_REACT_ACT_ENVIRONMENT = previous.act;
        delete globalThis.__classMonitorTest;
        await rm(directory, { recursive: true, force: true });
      } };
  } catch (error) {
    if (root) await act(async () => root.unmount());
    browser.close();
    globalThis.window = previous.window; globalThis.document = previous.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous.act;
    delete globalThis.__classMonitorTest;
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

test('class monitor loads their entire class separately from their own profile and saves only the chosen student/date', async () => {
  const fixture = await setup();
  try {
    const { body, subscriptions, writes, click } = fixture;
    assert.equal(body.querySelectorAll('tbody tr').length, 3, 'self-only App data must not limit the class roster');
    assert.match(body.body.textContent, /Trần Thị Bình/);
    assert.doesNotMatch(body.body.textContent, /Sai lớp|Sai cơ sở|Sai năm|Đã nghỉ/);
    assert.equal(subscriptions.length, 2);
    for (const { source } of subscriptions) assert.deepEqual(source.filters.slice(0, 3), [
      ['schoolYear', '==', '2026-2027'], ['schoolCode', '==', 'NAN'], ['className', '==', '9A']
    ]);
    const cp = () => body.querySelector('[aria-label="Vắng có phép: Trần Thị Bình"]');
    await click(cp());
    assert.equal(writes.length, 1);
    assert.equal(writes[0].payload.student.id, 'binh');
    assert.equal(writes[0].payload.className, '9A');
    assert.equal(writes[0].payload.schoolCode, 'NAN');
    assert.equal(cp().disabled, false, 'another choice can be queued while saving');
    assert.equal(cp().getAttribute('aria-pressed'), 'true', 'the selected status responds before the network');
    assert.equal(cp().getAttribute('aria-busy'), 'true', 'pending selections are visibly distinguished from committed data');
    await act(async () => writes[0].resolve({ studentId: 'binh', studentName: 'Trần Thị Bình', status: 'CP', updatedAt: 1 }));
    assert.equal(cp().getAttribute('aria-pressed'), 'true', 'successful saves update immediately without waiting for the poll');
    await click(cp());
    assert.equal(writes[1].payload.status, '');
    assert.equal(writes[1].payload.expectedEntry.status, 'CP');
    await act(async () => writes[1].reject(new Error('Mất kết nối')));
    assert.equal(cp().getAttribute('aria-pressed'), 'true', 'a failed write preserves the saved absence');
    assert.match(fixture.notifications.at(-1)[0], /Chưa lưu.*Mất kết nối/);
    const days = [...body.querySelectorAll('[aria-label="Chọn ngày điểm danh"] button')];
    await click(days.find(button => button.getAttribute('aria-pressed') !== 'true'));
    assert.equal(cp().getAttribute('aria-pressed'), 'false', 'a new day uses its own records');
    assert.equal(subscriptions.length, 2, 'changing day must not restart roster loading');
    await fixture.render({ ...leader, id: 'new-leader', className: '8B', schoolCode: 'TQK' });
    assert.ok(subscriptions.slice(0, 2).every(row => row.closed));
    assert.doesNotMatch(body.body.textContent, /Trần Thị Bình/);
    assert.deepEqual(subscriptions[2].source.filters.slice(0, 3), [
      ['schoolYear', '==', '2026-2027'], ['schoolCode', '==', 'TQK'], ['className', '==', '8B']
    ]);
  } finally { await fixture.dispose(); }
});

test('an approved leave returned by the server settles the monitor queue as CP instead of retrying KP forever', async () => {
  const fixture = await setup();
  try {
    const { body, click, writes } = fixture;
    await click(body.querySelector('[aria-label="Vắng không phép: Trần Thị Bình"]'));
    assert.equal(writes.length, 1); assert.equal(writes[0].payload.status, 'KP');
    await act(async () => writes[0].resolve({ studentId: 'binh', studentName: 'Trần Thị Bình', status: 'CP', reportedStatus: 'KP', leaveRequestId: 'approved-request', updatedAt: 10 }));
    assert.equal(writes.length, 1, 'a canonical CP response must not start another KP write');
    assert.equal(body.querySelector('[aria-label="Vắng có phép: Trần Thị Bình"]').getAttribute('aria-pressed'), 'true');
    assert.match(body.body.textContent, /Đơn nghỉ đã duyệt/);
    assert.doesNotMatch(body.querySelector('.monitor-attendance-footer').textContent, /Đang lưu/);
  } finally { await fixture.dispose(); }
});

test('an admin correction returned to the monitor stays present and does not restart the save queue', async () => {
  const fixture = await setup();
  try {
    await fixture.click(fixture.body.querySelector('[aria-label="Vắng không phép: Trần Thị Bình"]'));
    await act(async () => fixture.writes[0].resolve({ studentId: 'binh', status: '', reportedStatus: 'KP', leaveRequestId: 'approved-request', leaveAttendanceOverride: true, updatedAt: 11 }));
    assert.equal(fixture.writes.length, 1);
    assert.equal(fixture.body.querySelector('[aria-label="Vắng có phép: Trần Thị Bình"]').getAttribute('aria-pressed'), 'false');
    assert.match(fixture.body.body.textContent, /Admin đã điều chỉnh · Có mặt/);
    assert.doesNotMatch(fixture.body.querySelector('.monitor-attendance-footer').textContent, /Đang lưu/);
  } finally { await fixture.dispose(); }
});

test('admin rapidly clears approved CP to white and totals stay clear after both queued writes finish', async () => {
  const approved = { studentId: 'leader', status: 'CP', leaveRequestId: 'approved-leave', leaveApprovedAt: 1, updatedAt: 1 };
  const fixture = await setup({ mode: 'admin', students: [leader], attendance: [{ id: 'day', schoolYear: '2026-2027', schoolCode: 'NAN', className: '9A', date: '2026-10-01', records: { leader: approved } }] });
  try {
    const { body, browser, click, writes } = fixture;
    const select = body.querySelector('[aria-label="Thời gian điểm danh"]');
    await act(async () => { select.value = '2026-10'; select.dispatchEvent(new browser.Event('change', { bubbles: true })); });
    const cell = () => body.querySelector('[aria-label^="Nguyễn Văn An, 01/10/2026:"]');
    assert.equal(cell().textContent, 'CP');
    await click(cell()); await click(cell());
    assert.equal(cell().textContent, '-'); assert.equal(writes[0].payload.overrideApprovedLeave, true);
    await act(async () => writes[0].resolve({ ...approved, status: 'KP', leaveAttendanceOverride: true, updatedAt: 2 }));
    assert.equal(writes.length, 2); assert.equal(writes[1].payload.status, '');
    await act(async () => writes[1].resolve({ ...approved, status: '', leaveAttendanceOverride: true, updatedAt: 3 }));
    assert.equal(cell().textContent, '-'); assert.equal(cell().getAttribute('aria-busy'), 'false');
    const row = cell().closest('tr');
    assert.deepEqual([...row.cells].slice(-3).map(item => item.textContent), ['0', '0', '0']);
  } finally { await fixture.dispose(); }
});

test('scoped class monitor uses the authorized server roster, without direct Firestore queries', async () => {
  const fixture = await setup({ scoped: true });
  try {
    assert.equal(fixture.subscriptions.length, 0);
    assert.equal(fixture.requests.length, 1);
    assert.deepEqual(fixture.requests[0].slice(0, 3), ['data', 'classOps', {}]);
    assert.equal(fixture.body.querySelectorAll('tbody tr').length, 3);
    const cp = fixture.body.querySelector('[aria-label="Vắng có phép: Lê Văn Chi"]');
    await fixture.click(cp);
    await act(async () => fixture.writes[0].resolve({ studentId: 'chi', status: 'CP', updatedAt: 2 }));
    assert.equal(cp.getAttribute('aria-pressed'), 'true');
  } finally { await fixture.dispose(); }
});

test('load failures are visible and retryable, and ordinary students do not load a class roster', async () => {
  const fixture = await setup({ loadError: true });
  try {
    assert.match(fixture.body.querySelector('[role="alert"]').textContent, /Không tải được/);
    assert.equal(fixture.body.querySelector('table'), null);
    fixture.recover();
    await fixture.click([...fixture.body.querySelectorAll('button')].find(button => button.textContent === 'Thử lại'));
    assert.equal(fixture.body.querySelectorAll('tbody tr').length, 3);
    const count = fixture.subscriptions.length;
    await fixture.render({ ...leader, isClassLeader: false });
    assert.equal(fixture.subscriptions.length, count);
    assert.equal(fixture.body.querySelector('table'), null);
    assert.match(fixture.body.querySelector('[role="alert"]').textContent, /Chưa có phân công lớp trưởng/);
    assert.ok(fixture.subscriptions.every(row => row.closed));
  } finally { await fixture.dispose(); }
});

test('rapid monitor choices stay responsive, serialize writes and roll back a failed queued change', async () => {
  const fixture = await setup();
  try {
    const { body, click, writes, subscriptions } = fixture;
    const cp = () => body.querySelector('[aria-label="Vắng có phép: Trần Thị Bình"]');
    const kp = () => body.querySelector('[aria-label="Vắng không phép: Trần Thị Bình"]');
    await click(cp());
    await click(kp());
    assert.equal(kp().getAttribute('aria-pressed'), 'true');
    assert.equal(writes.length, 1, 'only one request per cell may be in flight');
    assert.equal(body.querySelector('[data-copy-state]').disabled, true);
    const leaving = new fixture.browser.Event('beforeunload', { cancelable: true });
    fixture.browser.dispatchEvent(leaving);
    assert.equal(leaving.defaultPrevented, true, 'leaving while a save is pending requires the browser warning');
    await act(async () => subscriptions.find(row => row.source.name === 'class_attendance').next({ docs: [] }));
    assert.equal(kp().getAttribute('aria-pressed'), 'true', 'a stale subscription cannot hide the latest click');
    const committed = { studentId: 'binh', studentName: 'Trần Thị Bình', status: 'CP', updatedAt: 10 };
    await act(async () => writes[0].resolve(committed));
    assert.equal(writes.length, 2);
    assert.equal(writes[1].payload.status, 'KP');
    assert.deepEqual(writes[1].payload.expectedEntry, committed);
    assert.equal(kp().getAttribute('aria-pressed'), 'true');
    await act(async () => subscriptions.find(row => row.source.name === 'class_attendance').next({ docs: [] }));
    await act(async () => writes[1].reject(new Error('Máy chủ mất kết nối')));
    assert.equal(cp().getAttribute('aria-pressed'), 'true', 'failure restores the last confirmed state');
    assert.equal(cp().getAttribute('aria-busy'), 'false');
    const leavingAfterSave = new fixture.browser.Event('beforeunload', { cancelable: true });
    fixture.browser.dispatchEvent(leavingAfterSave);
    assert.equal(leavingAfterSave.defaultPrevented, false);
    assert.match(body.querySelector('[role="alert"]').textContent, /Máy chủ mất kết nối/);
    await click(body.querySelector('[data-copy-state]'));
    assert.match(fixture.copied[0], /CP: Trần Thị Bình/);
    assert.match(fixture.copied[0], /KP: Không có/);
  } finally { await fixture.dispose(); }
});

test('copy feedback is visible without a toast, resets on another day and reports clipboard failures', async () => {
  const fixture = await setup();
  try {
    const { body, browser, click } = fixture;
    const button = () => body.querySelector('[data-copy-state]');
    await click(button());
    assert.equal(button().getAttribute('data-copy-state'), 'copied');
    assert.match(button().textContent, /Đã sao chép/);
    assert.match(fixture.copied[0], /LỚP 9A/);
    assert.match(fixture.copied[0], /Năm học 2026-2027/);
    const nextDay = [...body.querySelectorAll('[aria-label="Chọn ngày điểm danh"] button')].find(day => day.getAttribute('aria-pressed') !== 'true');
    await click(nextDay);
    assert.equal(button().getAttribute('data-copy-state'), 'idle');
    browser.navigator.clipboard.writeText = async () => { throw new Error('Permission denied'); };
    body.execCommand = () => false;
    await click(button());
    assert.equal(button().getAttribute('data-copy-state'), 'error');
    assert.match(body.querySelector('[role="alert"]').textContent, /Chưa sao chép được/);
    body.execCommand = () => true;
    await click(button());
    assert.equal(button().getAttribute('data-copy-state'), 'copied', 'mobile selection fallback also confirms success');
    assert.equal(body.querySelector('[role="alert"]'), null);
  } finally { await fixture.dispose(); }
});

test('late copy completion cannot claim success for a different day', async () => {
  const fixture = await setup();
  try {
    let finish;
    fixture.browser.navigator.clipboard.writeText = () => new Promise(resolve => { finish = resolve; });
    const button = () => fixture.body.querySelector('[data-copy-state]');
    await fixture.click(button());
    assert.equal(button().getAttribute('data-copy-state'), 'copying');
    await fixture.click([...fixture.body.querySelectorAll('[aria-label="Chọn ngày điểm danh"] button')].find(day => day.getAttribute('aria-pressed') !== 'true'));
    await act(async () => finish());
    assert.equal(button().getAttribute('data-copy-state'), 'idle');
  } finally { await fixture.dispose(); }
});

test('admin cells update before saving, accept rapid cycling, and copy only the chosen day and filtered classes', async () => {
  const fixture = await setup({ mode: 'admin', students: roster.slice(0, 3).concat(roster[4]) });
  try {
    const { body, browser, click, writes, copied } = fixture;
    const select = body.querySelector('[aria-label="Thời gian điểm danh"]');
    await act(async () => { select.value = '2026-10'; select.dispatchEvent(new browser.Event('change', { bubbles: true })); });
    const cell = () => body.querySelector('[aria-label^="Nguyễn Văn An, 01/10/2026:"]');
    const copy = () => body.querySelector('[data-copy-state]');
    assert.ok(copy(), 'Admin also has the Zalo copy action');
    await click(cell());
    assert.equal(cell().textContent, 'CP');
    assert.equal(cell().getAttribute('aria-busy'), 'true');
    await click(cell());
    assert.equal(cell().textContent, 'KP');
    assert.equal(writes.length, 1);
    assert.equal(copy().disabled, true);
    await act(async () => writes[0].resolve({ studentId: 'leader', studentName: leader.fullName, status: 'CP', updatedAt: 1 }));
    assert.equal(writes[1].payload.status, 'KP');
    await act(async () => writes[1].resolve({ studentId: 'leader', studentName: leader.fullName, status: 'KP', updatedAt: 2 }));
    assert.equal(cell().textContent, 'KP');
    assert.equal(cell().getAttribute('aria-busy'), 'false');
    await act(async () => { select.value = 'day'; select.dispatchEvent(new browser.Event('change', { bubbles: true })); });
    assert.equal(body.querySelector('[aria-label="Ngày báo cáo Zalo"]').value, '2026-10-01');
    await click([...body.querySelectorAll('button')].find(button => button.textContent === 'Khối 9'));
    await click(copy());
    assert.match(copied[0], /01\/10\/2026/);
    assert.match(copied[0], /KP: Nguyễn Văn An/);
    assert.match(copied[0], /Có mặt: 2\/3/);
    assert.doesNotMatch(copied[0], /LỚP 8A|Sai lớp/);
    assert.match(copy().textContent, /Đã sao chép/);
    await click(cell());
    assert.equal(cell().textContent, '-');
    await act(async () => writes[2].reject(new Error('Không thể lưu')));
    assert.equal(cell().textContent, 'KP');
    assert.match(body.querySelector('[role="alert"]').textContent, /Không thể lưu/);
  } finally { await fixture.dispose(); }
});

test('admin weekly and monthly reports use the same filtered dates for totals, Zalo and PDF', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-01T12:00:00Z') });
  const record = (date, records, overrides = {}) => ({ id: date + (overrides.className || '9A'), schoolYear: '2026-2027', schoolCode: 'NAN', className: '9A', date, records, ...overrides });
  const attendance = [
    record('2026-09-29', { chi: { status: 'KP' } }),
    record('2026-09-30', { leader: { status: 'CP' } }),
    record('2026-10-01', { leader: { status: 'KP' } }),
    record('2026-10-02', { binh: { status: 'CP' } }),
    record('2026-10-03', { leader: { status: 'KP' } }),
    record('2026-10-05', { leader: { status: 'CP' } }),
    record('2026-10-01', { 'other-class': { status: 'KP' } }, { className: '8A' }),
    record('2026-10-01', { leader: { status: 'CP' } }, { schoolYear: '2025-2026' })
  ];
  const fixture = await setup({ mode: 'admin', students: [{ ...leader, birthDate: '2011-04-09' }, ...roster.slice(1, 3), roster[4]], attendance });
  try {
    const { body, browser, click, copied } = fixture;
    const button = label => body.querySelector(`button[aria-label="${label}"]`);
    const choose = async value => act(async () => {
      const select = body.querySelector('[aria-label="Thời gian điểm danh"]');
      select.value = value; select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await click([...body.querySelectorAll('button')].find(el => el.textContent === 'Khối 9'));
    await choose('2026-9');
    await choose('week');
    assert.equal(button('Tuần báo cáo trước').disabled, true, 'the first week does not extend into the previous school year');
    assert.doesNotMatch(body.querySelector('.attendance-table thead').textContent, /31\/8/);
    for (let step = 0; step < 4; step++) await click(button('Tuần báo cáo sau'));
    assert.match(body.body.textContent, /28\/09\/2026 – 02\/10\/2026/);
    const leaderRow = () => [...body.querySelectorAll('.attendance-table tbody tr')].find(row => row.textContent.includes(leader.fullName));
    assert.deepEqual([...leaderRow().cells].slice(-3).map(cell => cell.textContent), ['1', '1', '2'], 'a crossing-month week includes September and October, not the next week');
    assert.equal(leaderRow().querySelectorAll('.attendance-day-button').length, 5);
    assert.equal(leaderRow().cells[2].textContent, '09/04/2011');
    const currentColumn = () => body.querySelector('.attendance-table th[aria-current="date"]');
    assert.equal(currentColumn().dataset.attendanceDate, '2026-10-01', 'today follows the actual date, not the selected week anchor');
    assert.match(currentColumn().textContent, /Hôm nay/);
    assert.equal(leaderRow().querySelector('.attendance-today-column').dataset.attendanceDate, '2026-10-01');
    assert.equal(leaderRow().querySelector('.attendance-today-column button').textContent, 'KP', 'highlighting preserves the saved attendance status');
    await click(button('Hiện thống kê'));
    const statsTotal = () => [...body.querySelector('section[aria-label="Thống kê điểm danh"] tfoot tr').cells].slice(-3).map(cell => cell.textContent);
    assert.deepEqual(statsTotal(), ['2', '2', '4']);
    await click(body.querySelector('[data-copy-state]'));
    assert.match(copied[0], /TUẦN 28\/09\/2026 – 02\/10\/2026/);
    assert.match(copied[0], /CP: Nguyễn Văn An \(1 buổi\), Trần Thị Bình \(1 buổi\)/);
    assert.match(copied[0], /TỔNG CỘNG: 4 lượt vắng \(CP 2, KP 2\)/);
    assert.doesNotMatch(copied[0], /Sai lớp|LỚP 8A/);
    let printHtml = '';
    browser.open = () => ({ document: { open() {}, write(value) { printHtml = value; }, close() {} }, focus() {} });
    await click(button('Xuất PDF điểm danh'));
    const pdfWindow = new JSDOM(printHtml).window;
    try {
      assert.match(pdfWindow.document.title, /TUẦN 28\/09\/2026 – 02\/10\/2026/);
      const pdfRow = [...pdfWindow.document.querySelectorAll('tbody tr')].find(row => row.cells[0].textContent === 'Nguyễn Văn');
      assert.deepEqual([...pdfRow.cells].slice(-3).map(cell => cell.textContent), ['1', '1', '2']);
      assert.equal(pdfWindow.document.querySelectorAll('tbody tr').length, 3);
      assert.equal(pdfRow.cells[3].textContent, '09/04/2011');
      assert.equal(pdfWindow.document.querySelectorAll('thead th').length, 12);
    } finally { pdfWindow.close(); }
    await choose('2026-10');
    assert.doesNotMatch(body.querySelector('.attendance-table thead').textContent, /Ngày sinh/);
    assert.equal(currentColumn().dataset.attendanceDate, '2026-10-01');
    assert.deepEqual([...leaderRow().cells].slice(-3).map(cell => cell.textContent), ['1', '1', '2']);
    assert.deepEqual(statsTotal(), ['2', '1', '3']);
    await click(body.querySelector('[data-copy-state]'));
    assert.match(copied[1], /THÁNG 10\/2026/);
    assert.match(copied[1], /TỔNG CỘNG: 3 lượt vắng \(CP 2, KP 1\)/);
    assert.doesNotMatch(copied[1], /Lê Văn Chi/);
    await choose('year');
    assert.equal(currentColumn(), null, 'aggregate reports do not mark a date column');
    assert.deepEqual(statsTotal(), ['3', '2', '5']);
    await choose('2026-10'); await choose('day');
    await act(async () => {
      const input = body.querySelector('[aria-label="Ngày báo cáo Zalo"]');
      Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value').set.call(input, '2026-10-01');
      input.dispatchEvent(new browser.Event('input', { bubbles: true }));
      input.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    assert.match(body.querySelector('.attendance-table thead').textContent, /Ngày sinh/);
    assert.equal(leaderRow().cells[2].textContent, '09/04/2011');
    await click(body.querySelector('[data-copy-state]'));
    assert.match(copied[2], /ĐIỂM DANH - 01\/10\/2026/);
    assert.match(copied[2], /Có mặt: 2\/3/);
    await choose('2027-5'); await choose('week');
    assert.equal(currentColumn(), null, 'a different week is not mistaken for today');
    for (let step = 0; step < 4; step++) await click(button('Tuần báo cáo sau'));
    assert.equal(button('Tuần báo cáo sau').disabled, true);
    assert.equal(leaderRow().querySelectorAll('.attendance-day-button').length, 1, 'the last week ends on May 31');
    assert.match(body.body.textContent, /31\/05\/2027 – 31\/05\/2027/);
    assert.equal(fixture.writes.length, 0, 'viewing, copying and exporting reports do not edit attendance');
  } finally { await fixture.dispose(); }
});

test('weekly navigation remains bounded when a school year starts or ends on a weekend', async () => {
  const student = { ...leader, schoolYear: '2025-2026' };
  const fixture = await setup({ mode: 'admin', students: [student] });
  try {
    const { body, browser, click } = fixture;
    const choose = value => act(async () => {
      const select = body.querySelector('[aria-label="Thời gian điểm danh"]');
      select.value = value; select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await fixture.render(student, '2025-2026');
    await choose('2026-5'); await choose('week');
    for (let step = 0; step < 4; step++) await click(body.querySelector('[aria-label="Tuần báo cáo sau"]'));
    assert.match(body.body.textContent, /25\/05\/2026 – 29\/05\/2026/);
    assert.equal(body.querySelector('[aria-label="Tuần báo cáo sau"]').disabled, true);
    await fixture.render(student, '2029-2030');
    await choose('week');
    await act(async () => {
      const input = body.querySelector('[aria-label="Ngày trong tuần báo cáo"]');
      Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value').set.call(input, '2029-09-01');
      input.dispatchEvent(new browser.Event('input', { bubbles: true }));
      input.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    assert.equal(body.querySelector('[aria-label="Ngày trong tuần báo cáo"]').value, '2029-09-03');
    assert.equal(body.querySelector('[aria-label="Tuần báo cáo trước"]').disabled, true);
    assert.match(body.body.textContent, /03\/09\/2029 – 07\/09\/2029/);
    assert.equal(fixture.writes.length, 0);
  } finally { await fixture.dispose(); }
});

test('admin absence filters follow the report period and grade, export visible rows and preserve complete class summaries', async () => {
  const present = { ...leader, id: 'present', fullName: 'Phạm Văn Dũng' };
  const record = (date, records, className = '9A') => ({ id: `${date}/${className}`, schoolYear: '2026-2027', schoolCode: 'NAN', className, date, records });
  const fixture = await setup({ mode: 'admin', students: [...roster.slice(0, 3), present, roster[4]], attendance: [
    record('2026-10-01', { leader: { status: 'CP' }, binh: { status: 'KP' } }),
    record('2026-10-02', { chi: { status: 'CP' }, binh: { status: 'CP' } }),
    record('2026-11-02', { leader: { status: 'KP' } }),
    record('2026-10-01', { 'other-class': { status: 'KP' } }, '8A')
  ] });
  try {
    const { body, browser, click, copied, writes } = fixture;
    const choose = (label, value) => act(async () => {
      const select = body.querySelector(`[aria-label="${label}"]`);
      select.value = value; select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    const filter = value => choose('Lọc tình trạng vắng', value);
    const period = value => choose('Thời gian điểm danh', value);
    const names = () => [...body.querySelectorAll('.attendance-table tbody .attendance-name-cell')].map(cell => cell.textContent);
    await period('2026-10'); assert.equal(names().length, 5);
    await filter('CP'); assert.deepEqual(new Set(names()), new Set(roster.slice(0, 3).map(student => student.fullName)));
    await filter('KP'); assert.deepEqual(new Set(names()), new Set([roster[1].fullName, roster[4].fullName]));
    await click([...body.querySelectorAll('button')].find(button => button.textContent === 'Khối 9'));
    assert.deepEqual(names(), [roster[1].fullName]); assert.match(body.querySelector('header').textContent, /1\/4 học sinh/);
    let printHtml = '';
    browser.open = () => ({ document: { open() {}, write(value) { printHtml = value; }, close() {} }, focus() {} });
    await click(body.querySelector('[aria-label="Xuất PDF điểm danh"]'));
    const print = new JSDOM(printHtml).window;
    try {
      assert.equal(print.document.querySelectorAll('tbody tr').length, 1);
      assert.match(print.document.querySelector('tbody').textContent, /Trần Thị\s+Bình/);
      assert.match(print.document.title, /Không phép \(KP\)/);
    } finally { print.close(); }
    await click(body.querySelector('[data-copy-state]'));
    assert.match(copied[0], /Sĩ số: 4 học sinh/); assert.match(copied[0], /Nguyễn Văn An/); assert.doesNotMatch(copied[0], /Sai lớp/);
    await filter('absent'); assert.equal(names().length, 3);
    await filter('present'); assert.deepEqual(names(), [present.fullName]);
    await period('2026-11'); assert.equal(names().length, 3);
    await filter('KP'); assert.deepEqual(names(), [leader.fullName]);
    await period('hk2'); assert.equal(names().length, 0);
    assert.match(body.querySelector('.attendance-table tbody').textContent, /Không có học sinh phù hợp bộ lọc/);
    assert.equal(body.querySelector('[aria-label="Xuất PDF điểm danh"]').disabled, true);
    assert.equal(writes.length, 0, 'filtering and exporting never write attendance');
    await period('2026-10'); await filter('CP');
    const column = date => body.querySelector(`button[aria-label="Lọc ngày ${date}"]`);
    const originalColumnCount = body.querySelectorAll('.attendance-table th[data-attendance-date]').length;
    await click(column('01/10/2026'));
    assert.deepEqual(names(), [leader.fullName]);
    assert.equal(body.querySelector('[aria-label="Ngày lọc vắng"]').value, '2026-10-01');
    assert.equal(column('01/10/2026').getAttribute('aria-pressed'), 'true');
    assert.equal(body.querySelectorAll('.attendance-table th[data-attendance-date]').length, originalColumnCount, 'filtering a column retains the entire monthly grid');
    await filter('KP'); assert.deepEqual(names(), [roster[1].fullName]);
    await click(column('02/10/2026')); assert.equal(names().length, 0, 'CP on another day does not count as KP on the selected day');
    await filter('CP'); assert.deepEqual(new Set(names()), new Set([roster[1].fullName, roster[2].fullName]));
    await click(body.querySelector('[aria-label="Xuất PDF điểm danh"]'));
    assert.match(printHtml, /Lọc ngày 02\/10\/2026/);
    await click(column('02/10/2026')); assert.equal(names().length, 3, 'clicking the selected column again restores whole-month filtering');
    await choose('Ngày lọc vắng', '2026-10-01'); assert.deepEqual(names(), [leader.fullName]);
    await filter('present'); assert.equal(names().length, 2, 'present on the selected day ignores absences on other days');
    await period('2026-11'); assert.equal(body.querySelector('[aria-label="Ngày lọc vắng"]').value, '', 'changing month clears the old day');
    await period('2026-10'); await filter('absent');
    for (const header of body.querySelectorAll('.attendance-table th[data-attendance-date]')) {
      const date = header.dataset.attendanceDate;
      await click(header.querySelector('button'));
      const expected = date === '2026-10-01' ? [leader.fullName, roster[1].fullName]
        : date === '2026-10-02' ? [roster[1].fullName, roster[2].fullName] : [];
      assert.deepEqual(new Set(names()), new Set(expected), `column ${date} filters its own records`);
    }
    await choose('Ngày lọc vắng', ''); await filter('CP');
    await click(body.querySelector('[aria-label^="Nguyễn Văn An, 01/10/2026:"]'));
    assert.equal(names().includes(leader.fullName), false, 'the filter follows an optimistic attendance edit immediately');
    await act(async () => writes[0].resolve({ studentId: 'leader', status: 'KP', updatedAt: 2 }));
    assert.equal(names().includes(leader.fullName), false);
    await fixture.render(leader, '2027-2028');
    assert.equal(body.querySelector('[aria-label="Lọc tình trạng vắng"]').value, 'all');
  } finally { await fixture.dispose(); }
});

test('queued changes keep their original year when the admin changes scope before completion', async () => {
  const fixture = await setup({ mode: 'admin', students: [leader] });
  try {
    const { body, click, writes } = fixture;
    const cell = body.querySelector('.attendance-day-button');
    await click(cell);
    await click(cell);
    const originalDate = writes[0].payload.date;
    await fixture.render(leader, '2027-2028');
    await act(async () => writes[0].resolve({ studentId: 'leader', status: 'CP', updatedAt: 1 }));
    assert.equal(writes.length, 2);
    assert.equal(writes[1].payload.schoolYear, '2026-2027');
    assert.equal(writes[1].payload.date, originalDate);
    await act(async () => writes[1].resolve({ studentId: 'leader', status: 'KP', updatedAt: 2 }));
    assert.match(body.body.textContent, /2027-2028/);
    assert.equal(body.querySelector('.attendance-day-button'), null, 'late saves do not populate the new year');
  } finally { await fixture.dispose(); }
});

test('admin attendance starts compact, preserves filters while collapsed and shows save failures outside the panel', async () => {
  const fixture = await setup({ mode: 'admin', students: roster.slice(0, 3), expandControls: false });
  try {
    const { body, browser, click, writes } = fixture;
    const toggle = () => body.querySelector('[aria-label="Bộ lọc và tùy chọn điểm danh"]');
    const panel = () => body.querySelector('#attendance-controls');
    assert.equal(panel().hidden, true); assert.equal(toggle().getAttribute('aria-expanded'), 'false');
    await click(toggle()); assert.equal(panel().hidden, false);
    await act(async () => {
      const select = body.querySelector('[aria-label="Lọc tình trạng vắng"]');
      select.value = 'present'; select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await click(toggle()); assert.equal(panel().hidden, true);
    assert.match(body.querySelector('header').textContent, /Không có buổi vắng/);
    const firstDay = body.querySelector('.attendance-table th[data-attendance-date]');
    await click(firstDay.querySelector('button'));
    assert.equal(panel().hidden, true, 'day-column filtering remains available with the panel closed');
    assert.match(body.querySelector('header p').textContent, new RegExp(firstDay.dataset.attendanceDate.split('-').reverse().join('/')));
    await click(toggle()); assert.equal(body.querySelector('[aria-label="Lọc tình trạng vắng"]').value, 'present');
    await click(toggle());
    await click(body.querySelector('.attendance-day-button'));
    await act(async () => writes[0].reject(new Error('Không lưu được')));
    const alert = body.querySelector('[role="alert"]');
    assert.match(alert.textContent, /Không lưu được/);
    assert.equal(alert.closest('#attendance-controls'), null, 'a collapsed panel cannot hide save failures');
    assert.equal(panel().hidden, true);
  } finally { await fixture.dispose(); }
});
