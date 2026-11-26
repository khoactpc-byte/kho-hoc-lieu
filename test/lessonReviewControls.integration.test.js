import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act, useState } from 'react';
import { JSDOM } from 'jsdom';

test('review options reset disabled essays and chip delete does not open or delete another review', async () => {
  const directory = await mkdtemp(resolve('node_modules/.lesson-review-controls-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const previous = Object.fromEntries(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(name => [name, globalThis[name]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  let root;
  try {
    await build({ entryPoints: ['src/components/LessonReviewOptions.jsx', 'src/components/LessonReviewChips.jsx', 'src/components/AiQuestionResult.jsx'], outdir: directory, absWorkingDir: resolve('.'), tsconfigRaw: {}, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, packages: 'external', jsx: 'automatic' });
    const { default: Options } = await import(pathToFileURL(join(directory, 'LessonReviewOptions.mjs')));
    const { default: Chips } = await import(pathToFileURL(join(directory, 'LessonReviewChips.mjs')));
    const { AiQuestionSaveBar: SaveBar } = await import(pathToFileURL(join(directory, 'AiQuestionResult.mjs')));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    const opened = [], removed = [];
    const reviews = [{ id: 'one', title: 'Toán tuần 5', questionCount: 5, essayQuestionCount: 2 }, { id: 'two', title: 'Toán tuần 6', questionCount: 10 }];
    function Harness({ busy = false }) {
      const [settings, setSettings] = useState(['auto', 0]);
      const [mode, setMode] = useState('quick');
      return React.createElement(React.Fragment, null,
        React.createElement(Options, { count: settings[0], essayCount: settings[1], disabled: busy, onChange: (count, essays) => setSettings([count, essays]), mode, onModeChange: setMode }),
        React.createElement('output', null, settings.join('|')),
        React.createElement(Chips, { reviews, onOpen: value => opened.push(value.id), onRemove: value => removed.push(value.id), removingIds: busy ? ['one'] : [] }));
    }
    await act(async () => root.render(React.createElement(Harness)));
    assert.ok(page.document.body.textContent.includes('Nhấn vào để chọn số lượng'));
    const mode = page.document.querySelector('[aria-label="Cách tạo câu hỏi"]');
    assert.equal(mode.value, 'quick');
    await act(async () => { mode.value = 'verified'; mode.dispatchEvent(new page.Event('change', { bubbles: true })); });
    assert.ok(page.document.body.textContent.includes('AI giải lại độc lập từng câu'));
    assert.equal(page.document.querySelector('[aria-label="Số câu tự luận"]'), null);
    await act(async () => page.document.querySelector('input[type="checkbox"]').click());
    assert.equal(page.document.querySelector('output').textContent, 'auto|1');
    const essays = page.document.querySelector('[aria-label="Số câu tự luận"]');
    assert.deepEqual([...essays.options].map(option => option.value), ['1', '2', '3', '4', '5']);
    await act(async () => { essays.value = '5'; essays.dispatchEvent(new page.Event('change', { bubbles: true })); });
    assert.equal(page.document.querySelector('output').textContent, 'auto|5');
    await act(async () => page.document.querySelector('input[type="checkbox"]').click());
    assert.equal(page.document.querySelector('output').textContent, 'auto|0');
    await act(async () => page.document.querySelector('[aria-label="Xóa Toán tuần 5"]').click());
    assert.deepEqual(removed, ['one']); assert.deepEqual(opened, []);
    await act(async () => page.document.querySelector('[aria-label="Xem Toán tuần 6"]').click());
    assert.deepEqual(opened, ['two']);
    await act(async () => root.render(React.createElement(Harness, { busy: true })));
    await act(async () => page.document.querySelector('[aria-label="Xóa Toán tuần 5"]').click());
    assert.deepEqual(removed, ['one'], 'a pending removal cannot be submitted twice');
    assert.equal(page.document.querySelector('fieldset').disabled, true);
    await act(async () => root.render(React.createElement(SaveBar, { saving: true, label: 'Lưu câu hỏi ôn tập', onSave: () => assert.fail('pending save cannot repeat') })));
    assert.equal(page.document.querySelector('button').disabled, true);
    assert.ok(page.document.querySelector('[role="status"]').textContent.includes('Đang lưu'));
    await act(async () => root.render(React.createElement(SaveBar, { saving: false, error: 'Câu 3 thiếu đáp án', label: 'Lưu câu hỏi ôn tập', onSave: () => {} })));
    assert.equal(page.document.querySelector('[role="alert"]').textContent, 'Câu 3 thiếu đáp án');
    assert.equal(page.document.querySelector('button').disabled, false);
  } finally {
    if (root) await act(async () => root.unmount());
    page.close(); for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[name]; else globalThis[name] = value; }
    assert.ok(directory.startsWith(resolve('node_modules') + sep));
    await rm(directory, { recursive: true, force: true });
  }
});
