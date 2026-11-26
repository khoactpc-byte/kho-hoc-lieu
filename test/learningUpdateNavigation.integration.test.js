import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act, useState } from 'react';
import { JSDOM } from 'jsdom';
import { buildLearningTicker, learningUpdateMetadata, learningUpdateDestination } from '../src/utils/learningUpdates.js';

test('grade-bound ticker opens the requested section after loading and cancels pending navigation on account changes', async () => {
  const directory = await mkdtemp(resolve('node_modules/.ticker-navigation-')), page = new JSDOM('<div id="root"></div>').window;
  const names = ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(names.map(key => [key, globalThis[key]]));
  const frames = new Map(), cancelled = new Set(), scrolls = []; let serial = 0, root;
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: callback => { const id = ++serial; frames.set(id, callback); return id; }, cancelAnimationFrame: id => cancelled.add(id) });
  page.HTMLElement.prototype.scrollIntoView = function () { scrolls.push(this.id); };
  const source = { schoolYear: '2026-2027', schoolCode: 'NAN', grade: '8', subject: 'Toán', lesson: '2', updatedAt: 1000, content: 'PRIVATE', isPublished: true };
  const quick = { ...source, id: 'quick-eight', type: 'quick_quiz' };
  const records = [learningUpdateMetadata('note', 'lesson-eight', source), learningUpdateMetadata('quiz', 'exam-eight', source),
    learningUpdateMetadata('material', quick.id, quick), learningUpdateMetadata('quiz', 'exam-six', { ...source, grade: '6' })];
  try {
    const outfile = join(directory, 'navigation.mjs');
    await build({ stdin: { contents: "export {default as Ticker} from './src/components/HomeUpdateTicker.jsx'; export {default as useScroll} from './src/hooks/useLearningUpdateScroll.js';", resolveDir: resolve('.') }, outfile,
      bundle: true, format: 'esm', platform: 'node', packages: 'external', jsx: 'automatic' });
    const { Ticker, useScroll } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    function Harness({ profileGrade = '8', loading = true, materials = [], enabled = true }) {
      const [scope, setScope] = useState({ grade: '6', subject: '', lesson: '' });
      const [target, finish] = useState(null), [viewing, setViewingMaterial] = useState(null);
      const items = buildLearningTicker({ records, schoolYear: source.schoolYear, schoolCode: 'NAN', student: true, grade: profileGrade });
      useScroll({ target, ...scope, studentGrade: profileGrade, enabled, loadingNote: loading, loadingQuiz: loading, materials, setViewingMaterial, finish });
      return React.createElement(React.Fragment, null,
        React.createElement(Ticker, { items, grade: profileGrade, onOpen: item => {
          const destination = learningUpdateDestination(item, { grade: profileGrade, schoolCode: 'NAN' });
          if (destination) { setScope(destination); finish(destination); }
        } }),
        React.createElement('output', { id: 'scope' }, `${scope.grade}|${scope.subject}|${scope.lesson}`),
        React.createElement('output', { id: 'pending' }, String(Boolean(target))),
        React.createElement('output', { id: 'viewing' }, viewing?.id || ''),
        !loading && React.createElement('div', { id: 'quiz-section' }, 'Bài kiểm tra'),
        !loading && React.createElement('div', { id: 'lesson-section' }, 'Bài học'));
    }
    const render = props => act(async () => root.render(React.createElement(Harness, props)));
    const click = text => act(async () => [...page.document.querySelectorAll('button[tabindex="0"]')].find(button => button.textContent.includes(text)).click());
    const flushFrames = () => act(async () => { for (const [id, callback] of [...frames]) { frames.delete(id); if (!cancelled.has(id)) callback(); } });
    const output = id => page.document.getElementById(id).textContent;
    await render({});
    assert.equal(output('scope'), '6||');
    assert.equal(page.document.querySelector('.home-update-track').textContent.includes('Toán 6'), false, 'viewing grade 6 does not change the account grade filter');
    await click('mở bài kiểm tra');
    assert.equal(output('scope'), '8|Toán|2');
    await flushFrames(); assert.deepEqual(scrolls, [], 'wait for the new quiz to load');
    await render({ loading: false }); await flushFrames();
    assert.deepEqual(scrolls, ['quiz-section']); assert.equal(output('pending'), 'false');
    await click('cập nhật bài học'); await flushFrames(); assert.deepEqual(scrolls, ['quiz-section', 'lesson-section']);
    // The other quiz notification is the embedded quick quiz, not the weekly exam.
    await act(async () => page.document.querySelectorAll('button[tabindex="0"]')[2].click());
    await flushFrames(); assert.equal(output('viewing'), '');
    await render({ loading: false, materials: [quick] }); await flushFrames(); assert.equal(output('viewing'), quick.id);
    await render({ loading: true }); await click('mở bài kiểm tra');
    await render({ profileGrade: '9', loading: false }); await flushFrames();
    assert.equal(output('pending'), 'false'); assert.deepEqual(scrolls, ['quiz-section', 'lesson-section']);
    assert.equal(page.document.querySelector('.home-update-track'), null);
    await render({ profileGrade: '', loading: false }); assert.equal(page.document.querySelector('.home-update-track'), null);
  } finally {
    if (root) await act(async () => root.unmount());
    names.forEach(key => { if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key]; });
    page.close(); await rm(directory, { recursive: true, force: true });
  }
});
