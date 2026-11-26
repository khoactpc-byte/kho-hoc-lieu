import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

test('review preview shows imported formulas, field errors and MathJax errors before saving', async () => {
  const directory = await mkdtemp(resolve('node_modules/.quiz-formula-preview-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const previous = Object.fromEntries(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  let root;
  try {
    await build({ entryPoints: [resolve('src/components/AiQuestionResult.jsx')], outdir: directory, absWorkingDir: resolve('.'), tsconfigRaw: {}, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, packages: 'external', jsx: 'automatic' });
    const { default: Preview, AiQuestionSaveBar: SaveBar } = await import(pathToFileURL(join(directory, 'AiQuestionResult.mjs')));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    const ref = React.createRef();
    const formulas = [String.raw`\(a + b = b + a\)`, String.raw`\(a + (b + c) = (a + b) + c\)`, String.raw`\(a - b = b - a\)`, String.raw`\(a + 0 = a\)`];
    const response = [1, 2, 3].map(number => `Câu ${number}. Tính chất giao hoán?\n${formulas.map((formula, index) => `${'ABCD'[index]}. ${formula}`).join('\n')}`).join('\n') + '\n<div class="teacher-only">Đáp án: 1A 2A 3A</div>';
    const render = text => act(async () => root.render(React.createElement(Preview, { response: text, html: '', previewRef: ref, editable: true, onChange: () => {} })));
    await render(response);
    assert.equal(page.document.querySelectorAll('article').length, 3);
    assert.equal(page.document.querySelector('[role="alert"]'), null);
    assert.ok(page.document.querySelector('article').textContent.includes(formulas[2]));
    await act(async () => {
      const error = page.document.createElement('mjx-merror');
      error.setAttribute('data-mjx-error', 'Unknown command');
      ref.current.querySelector('article').append(error);
    });
    assert.match(page.document.querySelector('[role="alert"]').textContent, /không hiển thị được/);
    await render(response.replace(formulas[0], 'b ='));
    assert.match(page.document.querySelector('[role="alert"]').textContent, /Câu 1, phương án A/);
    assert.ok(page.document.body.textContent.includes('Thầy cô vẫn cần duyệt'));
    const structured = JSON.stringify({ complete: true, warnings: [], essays: [], questions: [1, 2, 3].map(number => ({
      text: `Tính ${number}+1?`, options: { a: `${number + 1}.`, b: `${number + 2}.`, c: `${number + 3}.`, d: `${number + 4}.` }, answer: 'a', explanation: `${number}+1=${number + 1}.`
    })) });
    let repairs = 0, changed;
    await act(async () => root.render(React.createElement(Preview, { response: structured, html: '', previewRef: ref, editable: true,
      onRepair: () => { repairs++; }, onChange: value => { changed = JSON.parse(value); } })));
    assert.equal(page.document.querySelectorAll('article').length, 3, 'punctuated numeric options remain in their own question');
    assert.equal(page.document.querySelector('[role="alert"]'), null);
    assert.ok(page.document.querySelector('article .text-red-700').textContent.includes('Đáp án đúng'));
    await act(async () => [...page.document.querySelectorAll('button')].find(button => button.textContent.includes('Nhờ AI')).click());
    assert.equal(repairs, 1);
    const answer = page.document.querySelector('select');
    await act(async () => { answer.value = 'b'; answer.dispatchEvent(new page.Event('change', { bubbles: true })); });
    await act(async () => [...page.document.querySelectorAll('button')].find(button => button.textContent === 'Áp dụng bản sửa').click());
    assert.equal(changed.questions[0].answer, 'b', 'teachers can edit the key without editing JSON');
    await act(async () => root.render(React.createElement(SaveBar, { disabled: true, label: 'Lưu câu hỏi ôn tập', onSave: () => assert.fail('invalid or in-flight result must not save') })));
    assert.equal(page.document.querySelector('button').disabled, true);
  } finally {
    if (root) await act(async () => root.unmount());
    page.close();
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key];
    }
    assert.ok(directory.startsWith(resolve('node_modules') + sep));
    await rm(directory, { recursive: true, force: true });
  }
});
