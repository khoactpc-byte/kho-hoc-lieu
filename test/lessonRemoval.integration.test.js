import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

test('lesson removal waits for own saves, cancels stale scopes, preserves undo and refuses to overwrite newer content', async () => {
  const directory = await mkdtemp(resolve('node_modules/.lesson-removal-test-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const previous = Object.fromEntries(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  let root;
  try {
    const outfile = join(directory, 'hook.mjs');
    await build({ entryPoints: ['src/hooks/useLessonRemoval.js'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external' });
    const { default: useLessonRemoval } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    let api, draft = { noteId: 'A', baseContent: 'saved A', content: 'unsaved A', layoutMode: 'double', baseLayoutMode: 'auto', authorId: 'teacher' };
    const documents = new Map([['A', 'saved A'], ['B', 'keep B']]), writes = [], errors = [];
    let cancelled = 0, waiter = async () => undefined;
    function Fixture({ contextKey = 'teacher/A', allowed = true, ownerKey = 'teacher' }) {
      api = useLessonRemoval({ contextKey, ownerKey, allowed, getDraft: () => ({ ...draft }), cancelScheduledSave: () => cancelled++, waitForSaves: id => waiter(id),
        saveDraft: async value => { if (documents.get(value.noteId) !== value.baseContent) throw new Error('Concurrent edit'); documents.set(value.noteId, value.content); writes.push(value); },
        onSaved: value => { draft = { ...value, baseContent: value.content, baseLayoutMode: value.layoutMode }; }, onError: error => errors.push(error.message) });
      return React.createElement('output', null, `${api.busy}|${api.canRestore}`);
    }
    const render = props => act(async () => root.render(React.createElement(Fixture, props)));
    await render({});
    let release; waiter = () => new Promise(resolve => { release = resolve; });
    let removal;
    await act(async () => { removal = api.remove('teacher/A'); });
    assert.equal(api.busy, true); assert.equal(api.isBlocked('A'), true); assert.equal(writes.length, 0);
    assert.equal(await api.remove('teacher/A'), false, 'double clicks cannot queue a second deletion');
    await act(async () => { documents.set('A', 'own pending save'); release({ content: 'own pending save', layoutMode: 'auto' }); await removal; });
    assert.equal(documents.get('A'), ''); assert.equal(documents.get('B'), 'keep B'); assert.equal(api.canRestore, true);
    waiter = async () => undefined;
    await act(async () => api.restore()); assert.equal(documents.get('A'), 'unsaved A', 'undo includes the unsaved editor content');
    assert.equal(api.canRestore, false); assert.equal(cancelled, 2);

    await act(async () => api.remove('teacher/A'));
    draft.content = 'new local work';
    await act(async () => api.restore()); assert.equal(documents.get('A'), ''); assert.match(errors.at(-1), /nội dung mới/);
    draft.content = ''; documents.set('A', 'another teacher changed A');
    await act(async () => api.restore()); assert.equal(documents.get('A'), 'another teacher changed A'); assert.equal(api.canRestore, true);
    await render({ contextKey: 'teacher/B' }); assert.equal(api.canRestore, false);
    assert.equal(await api.remove('teacher/A'), false, 'a confirmation from a previous lesson cannot delete the new context');
    await render({ ownerKey: 'other', contextKey: 'other/A' }); assert.equal(api.canRestore, false);

    draft = { ...draft, baseContent: 'another teacher changed A', content: 'A draft' };
    await render({}); waiter = () => new Promise(resolve => { release = resolve; });
    const beforeCount = writes.length;
    await act(async () => { removal = api.remove('teacher/A'); });
    await render({ contextKey: 'teacher/B' });
    await act(async () => { release(); await removal; }); assert.equal(writes.length, beforeCount);
    await render({}); await act(async () => { removal = api.remove('teacher/A'); });
    await render({ allowed: false }); await act(async () => { release(); await removal; });
    assert.equal(writes.length, beforeCount, 'losing write permission while waiting cancels deletion');
  } finally {
    if (root) await act(async () => root.unmount());
    page.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
    assert.ok(directory.startsWith(resolve('node_modules') + sep)); await rm(directory, { recursive: true, force: true });
  }
});
