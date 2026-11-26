import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

test('data safety shows unknown counts while loading and keeps last successful statistics after refresh fails', async () => {
  const directory = await mkdtemp(resolve('node_modules/.summary-test-'));
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  globalThis.window = dom.window; globalThis.document = dom.window.document; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(dom.window.document.getElementById('root'));
  const requests = [], notifications = [];
  let captures = 0;
  globalThis.__summaryTest = { load: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) };
  try {
    const outfile = join(directory, 'component.mjs');
    await build({ entryPoints: ['src/components/AdminDataSafetyWorkspace.jsx'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'summary-backend', setup(builder) {
        builder.onResolve({ filter: /services\/systemSummary$|utils\/helpers$|config\/firebase$/ }, args => ({ path: args.path, namespace: 'fake' }));
        builder.onLoad({ filter: /.*/, namespace: 'fake' }, args => ({ contents: args.path.endsWith('systemSummary') ? 'export const readSystemSummary=()=>globalThis.__summaryTest.load();'
          : args.path.endsWith('helpers') ? 'export const postAppsScript=async data=>globalThis.__summaryTest.post?globalThis.__summaryTest.post(data):({backups:[]});'
          : 'export const appId="test",db={},auth={};', loader: 'js' }));
      } }] });
    const Component = (await import(pathToFileURL(outfile))).default;
    const notify = message => notifications.push(message);
    await act(async () => root.render(React.createElement(Component, { snapshot: { collections: {} }, captureSnapshot: () => { captures++; }, showNotification: notify })));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    assert.match(dom.window.document.body.textContent, /Đang lấy thống kê dữ liệu/);
    assert.doesNotMatch(dom.window.document.body.textContent, /0 hồ sơ học sinh/);
    assert.equal(captures, 0, 'opening statistics must not capture a backup');
    await act(async () => requests[0].resolve({ counts: { students: 25, scorebooks: 3, class_attendance: 0 }, readAt: 1234 }));
    assert.match(dom.window.document.body.textContent, /25 hồ sơ học sinh, 3 sổ điểm, 0 bảng điểm danh/);
    assert.match(dom.window.document.body.textContent, /Dữ liệu lúc/);
    const button = [...dom.window.document.querySelectorAll('button')].find(item => item.textContent === 'Làm mới thống kê');
    await act(async () => button.click());
    await act(async () => requests[1].reject(new Error('network')));
    assert.match(dom.window.document.body.textContent, /25 hồ sơ học sinh/);
    assert.match(notifications.at(-1), /Chưa tải được thống kê/);
    assert.equal(captures, 0);

    const mailboxCalls = [], confirmations = [];
    let sentMessages = [
      { id: 'mail-1', schoolYear: '2026-2027', recipientType: 'student', recipientValue: 'DEMO001', recipientLabel: 'Học sinh mẫu An - DEMO001', title: 'Bổ sung hồ sơ', body: 'Thiếu ảnh thẻ', createdAt: Date.UTC(2026, 9, 15, 0, 30), readCount: 0, readBy: [] },
      { id: 'mail-2', schoolYear: '2026-2027', recipientType: 'student', recipientValue: 'DEMO002', recipientLabel: 'Học sinh mẫu Bình - DEMO002', title: 'Bổ sung hồ sơ', body: 'Thiếu tỉnh nơi sinh', createdAt: Date.UTC(2026, 9, 15, 0, 31), readCount: 1, readBy: ['DEMO002'] },
      { id: 'old-mail', schoolYear: '2025-2026', recipientType: 'student', recipientValue: 'DEMO001', recipientLabel: 'Năm cũ', title: 'Thư năm cũ', body: 'Mẫu', createdAt: 1, readCount: 0, readBy: [] }
    ];
    globalThis.__summaryTest.post = async data => {
      mailboxCalls.push(data);
      if (data.action === 'listAdminMailboxMessages') return { messages: sentMessages };
      if (data.action === 'deleteStudentMailboxMessage') { sentMessages = sentMessages.filter(message => message.id !== data.messageId); return { status: 'success' }; }
      throw new Error(`Unexpected mailbox action: ${data.action}`);
    };
    let closeCount = 0;
    const historyProps = { key: 'mail-history', initialTab: 'mail', schoolYear: '2026-2027', showNotification: notify,
      students: [{ accessCode: 'DEMO001', schoolYear: '2026-2027' }, { accessCode: 'DEMO002', schoolYear: '2026-2027' }],
      onClose: () => { closeCount++; } };
    await act(async () => root.render(React.createElement(Component, historyProps)));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    const page = dom.window.document;
    const historyButton = label => [...page.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === label || item.textContent.trim() === label);
    assert.equal(page.querySelectorAll('article').length, 2, 'history filters to the year being checked');
    assert.equal(page.activeElement.getAttribute('aria-label'), 'Đóng lịch sử và an toàn dữ liệu');
    assert.equal(mailboxCalls[0].action, 'listAdminMailboxMessages');
    assert.match(page.body.textContent, /đã đọc 0\/1/);
    assert.match(page.body.textContent, /đã đọc 1\/1/);
    assert.doesNotMatch(page.body.textContent, /Thư năm cũ/);
    assert.equal(requests.length, 2, 'opening sent letters does not fetch backup statistics');
    const search = page.querySelector('[aria-label="Tìm thư đã gửi"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(search, 'DEMO001');
      search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    assert.equal(page.querySelectorAll('article').length, 1);
    dom.window.confirm = message => { confirmations.push(message); return false; };
    await act(async () => historyButton('Xóa riêng thư gửi tới Học sinh mẫu An - DEMO001').click());
    assert.match(confirmations[0], /Học sinh mẫu An - DEMO001/);
    assert.match(confirmations[0], /không thể hoàn tác nội dung đã đọc/);
    assert.equal(mailboxCalls.length, 1, 'cancelling the confirmation performs no deletion');
    dom.window.confirm = () => true;
    await act(async () => historyButton('Xóa riêng thư gửi tới Học sinh mẫu An - DEMO001').click());
    assert.deepEqual(mailboxCalls.find(call => call.action === 'deleteStudentMailboxMessage'), { action: 'deleteStudentMailboxMessage', messageId: 'mail-1', actor: 'Admin' });
    assert.ok(sentMessages.some(message => message.id === 'mail-2'));
    assert.equal(mailboxCalls.some(call => call.action === 'deleteStudentMailboxMessages'), false, 'removing one mistaken letter never calls bulk delete');
    globalThis.__summaryTest.post = async () => { throw new Error('Phiên admin đã hết hạn'); };
    await act(async () => historyButton('Tải lại thư đã gửi').click());
    assert.match(page.querySelector('[role="alert"]').textContent, /Phiên admin đã hết hạn/);
    await act(async () => page.querySelector('[role="dialog"]').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assert.equal(closeCount, 1);
  } finally {
    await act(async () => root.unmount()); dom.window.close(); globalThis.window = oldWindow; globalThis.document = oldDocument;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT; delete globalThis.__summaryTest;
    await rm(directory, { recursive: true, force: true });
  }
});
