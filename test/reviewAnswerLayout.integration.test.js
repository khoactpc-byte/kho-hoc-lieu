import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

test('actual review answers adapt after MathJax and resize without changing the selected answer or revealing corrections', async () => {
  const directory = await mkdtemp(resolve('node_modules/.review-answer-layout-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const keys = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(keys.map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  let root, width = 920, frameId = 0;
  const observers = new Set(), frames = new Map();
  page.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.add(this); }
    observe() {}
    disconnect() { observers.delete(this); }
  };
  page.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  page.cancelAnimationFrame = id => frames.delete(id);
  // JSDOM has no layout engine. Supply intrinsic widths for a long TeX source
  // and the much shorter rendered formula, while using the real app markup.
  page.Element.prototype.getBoundingClientRect = function () {
    const measured = this.matches('.lesson-review-option') ? (this.querySelector('mjx-container') ? 100 : this.textContent.includes('\\frac') ? 620 : 110) : width;
    return { width: measured, height: 34, x: 0, y: 0, top: 0, right: measured, bottom: 34, left: 0 };
  };
  try {
    const app = await readFile('src/App.jsx', 'utf8');
    const start = app.indexOf('<div className="lesson-review-answers">');
    const end = app.indexOf('\n                    </div>\n                  ))}', start);
    assert.ok(start > 0 && end > start);
    const block = app.slice(start, end);
    const source = `import React,{useEffect,useRef,useState} from 'react';
import {observeReviewAnswerLayout} from './src/utils/reviewAnswerLayout';
export default function Fixture({question,role='student'}) {
 const q=question, root=useRef(null), [quickMaterialAnswers,setQuickMaterialAnswers]=useState({});
 const quickMaterialResult=null, quickMaterialWarning='', SERVER_QUIZ_ENABLED=false;
 const setQuickMaterialResult=()=>{}, setQuickMaterialWarning=()=>{};
 useEffect(()=>observeReviewAnswerLayout(root.current),[question,role]);
 return <section ref={root}>${block}<output>{JSON.stringify(quickMaterialAnswers)}</output></section>;
}`;
    await build({ stdin: { contents: source, resolveDir: resolve('.'), loader: 'jsx', sourcefile: 'review-answer-layout-fixture.jsx' }, outfile: join(directory, 'fixture.mjs'), absWorkingDir: resolve('.'), tsconfigRaw: {}, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic' });
    const { default: Fixture } = await import(pathToFileURL(join(directory, 'fixture.mjs')));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    const question = { id: 'subtraction', correctOptionId: 'd', displayOptions: ['Số trừ', 'Tổng', 'Số bị trừ', 'Hiệu'].map((text, index) => ({ id: 'abcd'[index], text })) };
    const render = (props = {}) => act(async () => root.render(React.createElement(Fixture, { question, ...props })));
    const flush = () => act(async () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); });
    const resize = async nextWidth => { width = nextWidth; observers.forEach(observer => observer.callback()); await flush(); };
    await render();
    const grid = page.document.querySelector('.lesson-review-answers');
    assert.equal(grid.dataset.columns, '4');
    const radio = grid.querySelectorAll('input')[2];
    await act(async () => grid.querySelectorAll('label')[2].click());
    assert.equal(radio.checked, true, 'the whole borderless answer remains clickable');
    assert.equal(page.document.querySelector('output').textContent, '{"subtraction":"c"}');
    assert.equal(grid.querySelector('.lesson-review-correction'), null, 'student sees no answer key');
    await resize(390); assert.equal(grid.dataset.columns, '2');
    await resize(260); assert.equal(grid.dataset.columns, '1');
    assert.equal(grid.querySelectorAll('input')[2], radio);
    assert.equal(radio.checked, true);
    const formulaQuestion = { ...question, displayOptions: question.displayOptions.map((option, index) => index ? option : { ...option, text: String.raw`\(\frac{1}{2}+\frac{1}{3}+\frac{1}{4}+\frac{1}{5}\)` }) };
    await render({ question: formulaQuestion });
    await resize(920); assert.equal(grid.dataset.columns, '1', 'long unrendered TeX cannot be classified as short');
    await act(async () => { grid.querySelector('.lesson-review-option-text').innerHTML = '<mjx-container>77/60</mjx-container>'; });
    await flush();
    assert.equal(grid.dataset.columns, '4', 'late MathJax output triggers measurement again');
    assert.equal(grid.querySelectorAll('input')[2], radio);
    assert.equal(radio.checked, true, 'rendering formulas and resizing cannot reset an answer');
    assert.equal(page.document.querySelector('output').textContent, '{"subtraction":"c"}');
    assert.equal(grid.classList.contains('is-measuring'), false);
    await render({ question: formulaQuestion, role: 'teacher' });
    assert.equal(grid.querySelectorAll('input').length, 0);
    const correct = grid.querySelector('.is-correct');
    assert.equal(correct.querySelector('.lesson-review-option-text > .lesson-review-correction').textContent, '✓ Đúng', 'the marker stays inside the correct answer text');
    assert.equal(correct.querySelector('.lesson-review-option-letter').textContent, 'D.');
  } finally {
    if (root) await act(async () => root.unmount());
    assert.equal(observers.size, 0);
    assert.equal(frames.size, 0);
    page.close();
    for (const key of keys) { if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key]; }
    assert.ok(directory.startsWith(resolve('node_modules') + sep));
    await rm(directory, { recursive: true, force: true });
  }
});
