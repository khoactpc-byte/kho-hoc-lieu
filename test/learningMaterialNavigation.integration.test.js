import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

test('teacher week buttons navigate to the exact assignment and failed loads never offer false missing weeks', async () => {
  const directory = await mkdtemp(resolve('node_modules/.learning-material-test-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  let root;
  try {
    const outfile = join(directory, 'tracker.mjs');
    await build({ entryPoints: ['src/components/TeacherLearningMaterialTracker.jsx'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'no-network', setup(builder) {
        builder.onResolve({ filter: /teacherLearningMaterials$/ }, () => ({ path: 'observer', namespace: 'stub' }));
        builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const observeTeacherLearningMaterials = () => () => {};' }));
      } }] });
    const { default: Tracker } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    const profile = { role: 'teacher', schoolCode: 'NAN', grades: ['8', '9'], subjects: ['Toán'] };
    const navigations = [], observers = [];
    const observe = (scope, success, error) => { observers.push({ scope, success, error }); return () => {}; };
    await act(async () => root.render(React.createElement(Tracker, { profile, schoolCode: 'NAN', schoolYear: '2026-2027',
      subscriptionScope: { user: { uid: 'teacher' } }, observeMaterials: observe, onOpenLesson: (row, lesson, missing) => navigations.push([row.grade, row.subject, row.schoolCode, lesson, missing]) })));
    const button = label => [...page.document.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === label);
    await act(async () => button('Theo dõi học liệu').click());
    assert.ok(page.document.querySelector('[role="status"]'));
    assert.equal(page.document.querySelector('.learning-material-table'), null);
    await act(async () => observers.at(-1).success({ loading: false, materials: [], quizzes: [], notes: [{ id: 'n', schoolCode: 'NAN', schoolYear: '2026-2027', grade: '8', subject: 'Toán', lesson: '2', content: 'Lesson' }] }));
    assert.equal(button('1 tuần đã có Toán khối 8').textContent, '1');
    await act(async () => button('1 tuần đã có Toán khối 8').click());
    assert.equal(button('Mở học liệu Toán khối 8 tuần 2').textContent, '2');
    await act(async () => button('Mở học liệu Toán khối 8 tuần 2').click());
    assert.deepEqual(navigations.at(-1), ['8', 'Toán', 'NAN', '2', undefined]);
    assert.equal(page.document.querySelector('[role="dialog"]'), null);
    await act(async () => button('Theo dõi học liệu').click());
    await act(async () => observers.at(-1).success({ loading: false, materials: [], notes: [], quizzes: [] }));
    assert.ok(page.document.querySelector('.learning-material-table').textContent.includes('Lớp 9A'));
    const toggles = [...page.document.querySelectorAll('.learning-week-toggle')];
    await act(async () => toggles.at(-1).click());
    assert.equal(toggles.at(-1).textContent, 'Thu gọn');
    assert.equal(toggles.at(-1).previousElementSibling.textContent, '34');
    assert.equal(button('Thêm học liệu Toán khối 9 tuần 35'), undefined);
    assert.equal(button('Thêm học liệu Toán khối 9 tuần 18'), undefined);
    await act(async () => button('Thêm học liệu Toán khối 9 tuần 1').click());
    assert.deepEqual(navigations.at(-1), ['9', 'Toán', 'NAN', '1', true]);
    await act(async () => button('Theo dõi học liệu').click());
    await act(async () => observers.at(-1).error('Unavailable'));
    assert.equal(page.document.querySelector('[role="alert"]').textContent, 'Unavailable');
    assert.equal(page.document.querySelector('.learning-material-table'), null);
  } finally {
    if (root) await act(async () => root.unmount());
    page.close(); for (const name of names) { if (previous[name] === undefined) delete globalThis[name]; else globalThis[name] = previous[name]; }
    await rm(directory, { recursive: true, force: true });
  }
});
