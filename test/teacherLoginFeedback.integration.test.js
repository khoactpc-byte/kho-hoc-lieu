import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act, useState } from 'react';
import { JSDOM } from 'jsdom';

test('real teacher login handler shows pending feedback, suppresses repeat clicks and restores the button after failure', async () => {
  const directory = await mkdtemp(resolve('node_modules/.teacher-login-feedback-'));
  const page = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' }).window;
  const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  let root;
  try {
    const outfile = join(directory, 'login.mjs');
    await build({ stdin: { contents: "export {default as Button} from './src/components/LoginSubmitButton.jsx'; export {default as Identity} from './src/components/TeacherIdentity.jsx'; export {default as Classes} from './src/components/TeacherClassPicker.jsx';", resolveDir: resolve('.') }, outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic' });
    const { Button, Identity, Classes } = await import(pathToFileURL(outfile));
    const source = await readFile('src/App.jsx', 'utf8');
    const start = source.indexOf('  const handleLogin = async () => {');
    const end = source.indexOf('\n  const handleLogout', start);
    const expression = source.slice(start, end).trim().replace(/^const handleLogin = /, '').replace(/;$/, '');
    const state = {}, requests = [], activeLoginRequestRef = { current: null }, loginSequenceRef = { current: 0 };
    let task, rejectRequest, pendingSetter;
    const context = { window: page, passwordInput: 'fixture-password', teacherUsername: 'sample', modalMode: 'teacher', activeLoginRequestRef, loginSequenceRef, loginAbortRef: { current: null },
      SCOPED_AUTH_ENABLED: false, STAFF_SERVER_SESSION_STORAGE_KEY: 'fixture-session', TEACHER_PROFILE_STORAGE_KEY: 'fixture-profile',
      postAppsScript: () => { requests.push('login'); return new Promise((resolveRequest, reject) => { state.resolveRequest = resolveRequest; rejectRequest = reject; }); },
      setIsLoggingIn: value => pendingSetter(value), setErrorMsg: value => { state.error = value; }, setTeacherProfile: value => { state.profile = value; },
      setIsTextbookExpanded: value => { state.books = value; }, setSelectedGrade: value => { state.grade = value; }, setSelectedSubject: () => {}, setSelectedLesson: () => {},
      setRole: value => { state.role = value; }, setLoginRole: () => {}, setShowPasswordModal: () => {}, showNotification: () => {}, setPasswordInput: () => {} };
    const login = Function(...Object.keys(context), `return (${expression});`)(...Object.values(context));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    function Harness() { const [pending, setPending] = useState(false); pendingSetter = setPending; return React.createElement(Button, { pending, onClick: () => { task = login(); } }); }
    await act(async () => root.render(React.createElement(Harness)));
    const button = () => page.document.querySelector('button');
    await act(async () => button().click());
    assert.equal(button().textContent, 'Đang đăng nhập…'); assert.equal(button().disabled, true); assert.equal(button().getAttribute('aria-busy'), 'true');
    await act(async () => { button().click(); await login(); }); assert.equal(requests.length, 1);
    await act(async () => { rejectRequest(new Error('Thử lại')); await task; });
    assert.equal(button().disabled, false); assert.equal(button().textContent, 'Đăng nhập'); assert.equal(state.error, 'Thử lại');
    await act(async () => button().click()); assert.equal(state.error, '');
    const profile = { role: 'teacher', fullName: 'Giáo viên mẫu', schoolCode: 'TQK', grades: ['8'], subjects: ['Toán'] };
    await act(async () => { state.resolveRequest({ staffSessionToken: 'fixture-token', teacherProfile: profile }); await task; });
    assert.equal(state.books, false); assert.equal(state.grade, '8'); assert.equal(state.role, 'teacher');
    await act(async () => root.render(React.createElement(React.Fragment, null, React.createElement(Identity, { profile }), React.createElement(Classes, { profile, grade: '8', onChange: () => {} }))));
    assert.ok(page.document.body.textContent.includes('Giáo viên mẫu'));
    assert.equal(page.document.querySelector('button').textContent, 'Lớp 8B');
  } finally {
    if (root) await act(async () => root.unmount());
    page.close(); for (const name of names) { if (previous[name] === undefined) delete globalThis[name]; else globalThis[name] = previous[name]; }
    await rm(directory, { recursive: true, force: true });
  }
});
