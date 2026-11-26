import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { adminTeachingAppPlugin } from './fixtures/adminTeachingAppPlugin.js';

test('real App: admin enters teacher workspace, edits both schools as admin, imports PDFs, previews students and respects year locks', async () => {
  const directory = await mkdtemp(resolve('node_modules/.admin-teaching-test-'));
  const page = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' }).window;
  const names = ['window', 'document', 'localStorage', 'sessionStorage', 'requestAnimationFrame', 'cancelAnimationFrame', 'fetch', 'setTimeout', 'clearTimeout', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  const timers = new Set();
  Object.assign(globalThis, { window: page, document: page.document, localStorage: page.localStorage, sessionStorage: page.sessionStorage,
    requestAnimationFrame: callback => setTimeout(callback, 0), cancelAnimationFrame: clearTimeout,
    setTimeout: (callback, delay, ...args) => { const timer = previous.setTimeout(callback, delay, ...args); timers.add(timer); return timer; },
    fetch: async (url, options) => {
      if (url === '/.netlify/functions/remember-login' && JSON.parse(options.body).action === 'restore') return { ok: true, json: async () => ({ role: 'admin', adminSessionToken: 'fixture-admin-session' }) };
      throw new Error('Live network is disabled in this test');
    }, IS_REACT_ACT_ENVIRONMENT: true });
  page.scrollTo = () => {}; page.HTMLElement.prototype.scrollIntoView = () => {};
  page.sessionStorage.setItem('khl-admin-server-session-v1', 'fixture-admin-session');
  page.localStorage.setItem('khl-admin-session-v1', JSON.stringify({ module: 'thcs', scope: 'full', expiresAt: Date.now() + 60000 }));
  let root;
  try {
    const outfile = join(directory, 'app.mjs');
    await build({ stdin: { contents: "export {default as App} from './src/App.jsx'; export {fixture} from './test/fixtures/adminTeachingFirestore.js';", resolveDir: resolve('.') },
      outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', define: { 'import.meta.env': '{}' }, plugins: [adminTeachingAppPlugin()] });
    const { App, fixture } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
    const buttons = () => [...page.document.querySelectorAll('button')];
    const findButton = text => buttons().find(button => button.textContent.trim().toLocaleLowerCase('vi') === text.toLocaleLowerCase('vi') || button.getAttribute('aria-label') === text);
    const click = async text => { const button = findButton(text); assert.ok(button, `Missing button: ${text}`); await act(async () => button.click()); await settle(); };
    const select = async (label, value) => {
      const control = page.document.querySelector(`select[aria-label="${label}"]`); assert.ok(control, `Missing select: ${label}`);
      await act(async () => { control.value = value; control.dispatchEvent(new page.Event('change', { bubbles: true })); }); await settle();
    };
    await act(async () => root.render(React.createElement(App))); await settle();
    await click('Hỗ trợ giáo viên');
    assert.ok(page.document.querySelector('[aria-label="Admin hỗ trợ giáo viên"]'));
    for (let grade = 1; grade <= 9; grade++) assert.ok(findButton(`Lớp ${grade}A`));
    await click('Lớp 6A'); await click('Toán');
    await click('Tuần 1');
    await click('Điểm số');
    const scorePopup = page.document.querySelector('[role="dialog"][aria-label="Điểm số"]');
    assert.ok(scorePopup, 'points opens over the selected lesson');
    assert.match(scorePopup.textContent, /Lớp 6A.*Toán/);
    assert.ok(scorePopup.querySelector('table'), 'uses the real score-entry grid');
    assert.match(scorePopup.textContent, /TX1/); assert.match(scorePopup.textContent, /GK/); assert.match(scorePopup.textContent, /CK/);
    await click('Đóng'); assert.equal(page.document.querySelector('[aria-label="Điểm số"]'), null);
    const editor = page.document.querySelector('[contenteditable="true"][data-loaded-id="g6_Toán_l1"]');
    assert.ok(editor); assert.match(editor.textContent, /Bài học mẫu NAN/);
    await act(async () => { editor.innerHTML = '<h2>Bài NAN do admin sửa</h2>'; editor.dispatchEvent(new page.Event('input', { bubbles: true })); });
    await click('Lưu');
    assert.equal(fixture.documents.get('lesson_notes/g6_Toán_l1').authorId, fixture.uid);
    assert.match(fixture.documents.get('lesson_notes/g6_Toán_l1').content, /NAN do admin/);
    await click('Nhập PDF / Word'); assert.ok(page.document.querySelector('[role="dialog"]')); await click('Đóng nhập tài liệu');
    await click('Trang chủ'); await click('Lớp 7A'); await click('LS&ĐL'); await click('Tuần 5');
    assert.ok(findButton('Xóa bài học')); assert.equal(findButton('Xóa bài học').disabled, false);
    await click('Chỉnh sửa bài'); assert.ok(findButton('Xem bài học')); assert.equal(findButton('Xem công thức'), undefined);
    const historyEditor = page.document.getElementById('teacher-editor-box');
    assert.equal(historyEditor.dataset.loadedId, 'g7_Lịchsử&ĐịaLý_l5');
    const originalHistory = historyEditor.innerHTML;
    await click('Xóa bài học'); assert.match(page.document.body.textContent, /Tài liệu đính kèm và bài kiểm tra được giữ lại/);
    await click('Hủy'); assert.equal(fixture.documents.get('lesson_notes/g7_Lịchsử&ĐịaLý_l5').content, originalHistory);
    await click('Xóa bài học'); await click('Đồng ý');
    assert.equal(fixture.documents.get('lesson_notes/g7_Lịchsử&ĐịaLý_l5').content, '');
    assert.equal(historyEditor.innerHTML, ''); assert.equal(findButton('Xóa bài học').disabled, true);
    assert.ok(fixture.documents.has('materials/history-attachment')); assert.ok(fixture.documents.has('lesson_quizzes/history-quiz'));
    assert.equal(fixture.documents.get('learning_updates/note-g7_Lịchsử&ĐịaLý_l5').enabled, false);
    await click('Hoàn tác xóa'); assert.equal(fixture.documents.get('lesson_notes/g7_Lịchsử&ĐịaLý_l5').content, originalHistory);
    assert.equal(findButton('Hoàn tác xóa'), undefined);
    await click('Chuẩn hóa'); await click('Nhờ AI hỗ trợ');
    const popup = page.document.querySelector('#lesson-normalize-review-request');
    assert.match(popup.textContent, /rà chính tả và cách diễn đạt/); assert.doesNotMatch(popup.textContent, /công thức/);
    await click('Hủy yêu cầu'); await click('Đóng chuẩn hóa bài học');
    await select('Trường hỗ trợ', 'TQK');
    assert.ok(findButton('Lớp 9B')); await click('Lớp 9B'); await click('Toán'); await click('Tuần 1');
    const otherEditor = page.document.querySelector('[contenteditable="true"][data-loaded-id="TQK_g9_Toán_l1"]');
    assert.ok(otherEditor); assert.match(otherEditor.textContent, /Bài học mẫu TQK/);
    await act(async () => { otherEditor.innerHTML = '<h2>Bài TQK do admin sửa</h2>'; otherEditor.dispatchEvent(new page.Event('input', { bubbles: true })); });
    await click('Lưu');
    assert.equal(fixture.documents.get('lesson_notes/TQK_g9_Toán_l1').authorId, fixture.uid);
    assert.equal(fixture.documents.get('lesson_notes/TQK_g9_Toán_l1').schoolCode, 'TQK');
    assert.match(fixture.documents.get('lesson_notes/g6_Toán_l1').content, /NAN do admin/);
    await click('Xem thử giao diện học sinh');
    assert.equal(page.document.querySelector('[contenteditable="true"][data-loaded-id]'), null);
    assert.ok(page.document.querySelector('[aria-label="Trường hỗ trợ"]'));
    await click('Trở lại góc nhìn giáo viên');
    await select('Năm học hỗ trợ', '2025-2026');
    assert.match(page.document.body.textContent, /Đã khóa nhập liệu/);
    await click('Lớp 6B'); await click('Toán'); await click('Tuần 1');
    assert.equal(findButton('Lưu')?.disabled, true); assert.equal(findButton('Nhập PDF / Word')?.disabled, true);
    assert.equal(findButton('Xóa bài học')?.disabled, true);
    await click('Về Quản trị'); assert.equal(page.document.querySelector('[aria-label="Trường hỗ trợ"]'), null);
    assert.ok(findButton('Hỗ trợ giáo viên'));
    assert.equal(page.sessionStorage.getItem('khl-admin-server-session-v1'), 'fixture-admin-session');
    assert.equal(page.sessionStorage.getItem('khl-staff-server-session-v1'), null);
    assert.equal(fixture.claims.role, 'admin');
    assert.equal(fixture.calls.some(call => call.action === 'createStaffSession'), false);
  } finally {
    if (root) await act(async () => root.unmount());
    timers.forEach(previous.clearTimeout);
    page.close(); for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[name]; else globalThis[name] = value; }
    await rm(directory, { recursive: true, force: true });
  }
});
