import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createMathTypesetter } from '../src/utils/mathTypesetting.js';
const flush = () => new Promise(resolve => setImmediate(resolve));

test('plain content skips the download and the first TeX or MathML previews share one script', async () => {
  const { window } = new JSDOM('<div id="plain">Bài đọc</div><div id="tex">\\(x+1\\)</div><div id="mml"><math><mi>y</mi></math></div>');
  const plain = window.document.getElementById('plain');
  const tex = window.document.getElementById('tex');
  const mathml = window.document.getElementById('mml');
  const outcomes = [], renders = [];
  const typeset = createMathTypesetter(() => window);
  try {
    typeset(plain, success => outcomes.push(success));
    assert.equal(window.document.querySelector('script'), null);
    assert.deepEqual(outcomes, [true]);

    typeset(tex, success => outcomes.push(success));
    typeset(mathml, success => outcomes.push(success));
    const scripts = window.document.querySelectorAll('#MathJax-script');
    assert.equal(scripts.length, 1);
    assert.equal(window.MathJax.startup.typeset, false);
    assert.deepEqual(window.MathJax.tex.inlineMath, [['\\(', '\\)']]);
    window.MathJax.typesetPromise = async roots => { renders.push(roots); };
    scripts[0].dispatchEvent(new window.Event('load'));
    await flush();
    assert.deepEqual(renders, [[tex, mathml]]);
    assert.deepEqual(outcomes, [true, true, true]);
  } finally { window.close(); }
});

test('a failed on-demand download can be retried when a formula is requested again', async () => {
  const { window } = new JSDOM('<div id="math">\\[x\\]</div>');
  const root = window.document.getElementById('math');
  const outcomes = [];
  const typeset = createMathTypesetter(() => window);
  try {
    typeset(root, success => outcomes.push(success));
    const firstScript = window.document.getElementById('MathJax-script');
    firstScript.dispatchEvent(new window.Event('error'));
    await flush();
    assert.deepEqual(outcomes, [false]);
    assert.equal(firstScript.isConnected, false);

    typeset(root, success => outcomes.push(success));
    const retry = window.document.getElementById('MathJax-script');
    assert.ok(retry);
    assert.notEqual(retry, firstScript);
    window.MathJax.typesetPromise = async () => {};
    retry.dispatchEvent(new window.Event('load'));
    await flush();
    assert.deepEqual(outcomes, [false, true]);
  } finally { window.close(); }
});

test('math requested before CDN loading waits for startup and serializes later updates', async () => {
  const { window } = new JSDOM('<script id="MathJax-script"></script><div id="a"></div><div id="b"></div>');
  const calls = [];
  let finishStartup, finishTypeset;
  const typeset = createMathTypesetter(() => window);
  const a = window.document.getElementById('a'), b = window.document.getElementById('b');
  try {
    typeset(a); typeset(a);
    window.MathJax = { startup: { promise: new Promise(resolve => { finishStartup = resolve; }) }, typesetClear: () => {},
      typesetPromise: roots => { calls.push(roots); return new Promise(resolve => { finishTypeset = resolve; }); } };
    window.document.getElementById('MathJax-script').dispatchEvent(new window.Event('load'));
    await flush(); assert.equal(calls.length, 0);
    finishStartup(); await flush(); assert.deepEqual(calls, [[a]]);
    typeset(b); await flush(); assert.equal(calls.length, 1, 'no overlapping MathJax work');
    finishTypeset(); await flush(); assert.deepEqual(calls, [[a], [b]]);
    finishTypeset(); await flush();
    b.remove(); typeset(b); await flush(); assert.equal(calls.length, 2);
  } finally { window.close(); }
});

test('slow math loading warns once and automatically recovers when the script finally loads', async () => {
  const { window } = new JSDOM('<script id="MathJax-script"></script><div id="a"></div>');
  const warnings = [], calls = [], root = window.document.getElementById('a');
  window.addEventListener('khl-math-error', event => warnings.push(event.detail));
  const typeset = createMathTypesetter(() => window, 5);
  try {
    typeset(root);
    await new Promise(resolve => window.setTimeout(resolve, 15));
    assert.equal(warnings.length, 1);
    window.MathJax = { typesetPromise: async roots => { calls.push(roots); } };
    window.document.getElementById('MathJax-script').dispatchEvent(new window.Event('load'));
    await new Promise(resolve => window.setTimeout(resolve, 5));
    assert.deepEqual(calls, [[root]]);
  } finally { window.close(); }
});

test('completion callbacks report success or failure after the serialized renderer finishes', async () => {
  const { window } = new JSDOM('<div id="a"></div>');
  const root = window.document.getElementById('a'), outcomes = [];
  const typeset = createMathTypesetter(() => window);
  try {
    let release;
    window.MathJax = { typesetPromise: () => new Promise(resolve => { release = resolve; }) };
    typeset(root, success => outcomes.push(success));
    await flush(); assert.deepEqual(outcomes, []);
    release(); await flush(); assert.deepEqual(outcomes, [true]);
    window.MathJax.typesetPromise = async () => { throw new Error('renderer failed'); };
    typeset(root, success => outcomes.push(success)); await flush();
    assert.deepEqual(outcomes, [true, false]);
    root.remove(); typeset(root, success => outcomes.push(success));
    assert.deepEqual(outcomes, [true, false, false]);
  } finally { window.close(); }
});

test('opening an already rendered answer retains tracked formulas instead of clearing them and nesting assistive MathML', async () => {
  const { window } = new JSDOM('<div id="a">\\(x+1\\)</div>');
  const root = window.document.getElementById('a'), cleared = [];
  let renderPasses = 0;
  window.MathJax = { typesetClear: roots => cleared.push(...roots), typesetPromise: async roots => {
    renderPasses++;
    for (const node of roots) {
      const existingMathML = node.querySelector('math');
      if (existingMathML) existingMathML.innerHTML = '<mjx-container>duplicated MathML</mjx-container>';
      else node.innerHTML = '<mjx-container><mjx-assistive-mml><math><mi>x</mi></math></mjx-assistive-mml></mjx-container>';
    }
  } };
  const typeset = createMathTypesetter(() => window);
  try {
    typeset(root); await flush();
    typeset(root); await flush(); typeset(root); await flush();
    assert.equal(cleared.length, 1, 'only the original source render clears stale MathItems');
    assert.equal(renderPasses, 1, 'opening the answer does not reprocess assistive MathML');
    assert.equal(root.querySelectorAll('mjx-container').length, 1);
    root.innerHTML = '\\(y+2\\)'; typeset(root); await flush();
    assert.equal(cleared.length, 2, 'a replaced source still clears its previous formulas');
  } finally { window.close(); }
});
