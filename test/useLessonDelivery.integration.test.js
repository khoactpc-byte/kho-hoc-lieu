import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { createLessonDeliveryClient, LESSON_DELIVERY_PENDING_KEY } from '../src/services/lessonDelivery.js';
import { STAFF_SERVER_SESSION_STORAGE_KEY } from '../src/config/sessionKeys.js';

test('hook follows note changes, shares startup, respects login, and reconciles durable state without false success', async () => {
  const page = new JSDOM('<div id="root"></div>', { url: 'https://offline.test' }).window;
  const keys = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(keys.map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  const calls = [], waiting = [], outputs = new Map();
  page.localStorage.setItem(LESSON_DELIVERY_PENDING_KEY, '["noteA"]');
  page.sessionStorage.setItem(STAFF_SERVER_SESSION_STORAGE_KEY, 'session1');
  const client = createLessonDeliveryClient({ enabled: true, windowObject: page,
    fetchImpl: (_url, init) => new Promise(resolve => {
      calls.push(JSON.parse(init.body)); waiting.push(resolve);
    }) });
  globalThis.__lessonDeliveryHookClient = client;
  let root;
  try {
    // Load the real hook with only its imports redirected to the offline client.
    // An absolute React URL keeps both the hook and renderer on the same React instance.
    const source = (await readFile(new URL('../src/hooks/useLessonDelivery.js', import.meta.url), 'utf8'))
      .replace("from 'react'", `from ${JSON.stringify(import.meta.resolve('react'))}`)
      .replace(/import \{([^}]+)\} from '\.\.\/services\/lessonDelivery\.js';/,
        'const {$1} = {...globalThis.__lessonDeliveryHookClient, startLessonDeliveryRetries: globalThis.__lessonDeliveryHookClient.start};');
    const { useLessonDelivery } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    function View({ id = 'main', ...props }) {
      const result = useLessonDelivery(props);
      outputs.set(id, result);
      return React.createElement('output', { 'data-id': id }, `${result.state.noteId}:${result.state.status}:${result.state.syncing}`);
    }
    const { createRoot } = await import('react-dom/client');
    root = createRoot(page.document.getElementById('root'));
    const render = (props, second = false) => act(async () => {
      root.render(React.createElement(React.Fragment, null,
        React.createElement(View, { key: 'main', ...props }),
        second ? React.createElement(View, { key: 'second', id: 'second', noteId: 'noteA', enabled: props.enabled }) : null));
    });
    const finish = (index, status = 'synced') => act(async () => {
      waiting[index]({ ok: true, json: async () => ({ noteId: calls[index].noteId, status }) });
    });
    await render({ noteId: 'noteA', enabled: false });
    await act(async () => outputs.get('main').retry());
    assert.equal(calls.length, 0, 'disabled hook does not retry');
    await render({ noteId: 'noteA', enabled: true }, true);
    assert.equal(calls.length, 1, 'two enabled consumers share one startup request');
    assert.equal(outputs.get('main').state.syncing, true);
    await render({ noteId: 'noteB', enabled: true }, true);
    assert.equal(outputs.get('main').state.status, 'idle');
    assert.equal(calls.length, 1, 'note navigation does not restart pending retries');
    await finish(0);
    assert.equal(outputs.get('main').state.noteId, 'noteB', 'late old-note completion cannot overwrite the current note');
    assert.equal(outputs.get('second').state.status, 'synced');

    await render({ noteId: 'noteB', enabled: true, sourceState: { state: 'pending', requestId: 'r1' } });
    assert.equal(calls.length, 2, 'durable pending missing from local storage is retried');
    await render({ noteId: 'noteB', enabled: true, sourceState: { state: 'pending', requestId: 'r1' } });
    assert.equal(calls.length, 2, 'new snapshot of the same source request is attempted once');
    await render({ noteId: 'noteB', enabled: true, sourceState: { state: 'pending', requestId: 'r2' } });
    await finish(1);
    assert.equal(calls.length, 3, 'a new source revision during sync forces a follow-up');
    await finish(2);
    assert.equal(outputs.get('main').state.status, 'pending', 'durable pending remains unsynced until the source confirms it');
    await render({ noteId: 'noteB', enabled: true, sourceState: { state: 'error', requestId: 'r2', error: 'private details' } });
    assert.equal(outputs.get('main').state.status, 'error');
    assert.equal(outputs.get('main').state.error, 'sync_failed');
    assert.equal(calls.length, 3);
    await render({ noteId: 'noteB', enabled: true, sourceState: { state: 'synced', requestId: 'r2' } });
    assert.equal(outputs.get('main').state.status, 'synced');

    await render({ noteId: 'noteC', enabled: true, sourceState: { state: 'synced', published: false, contentHash: 'hash' } });
    assert.equal(outputs.get('main').state.status, 'synced', 'a fresh browser can display durable success');
    assert.equal(outputs.get('main').state.published, false);
    await render({ noteId: 'noteC', enabled: true, sourceState: { state: 'syncing', requestId: 'r3' } });
    assert.equal(outputs.get('main').state.status, 'pending');
    assert.equal(outputs.get('main').state.syncing, true);

    await act(async () => { void outputs.get('main').retry(); });
    await finish(3, 'error');
    await render({ noteId: 'noteC', enabled: true, sourceState: { state: 'synced', requestId: 'r3', contentHash: 'worker-hash' } });
    assert.equal(outputs.get('main').state.status, 'synced', 'durable worker success clears an earlier browser failure');
    assert.equal(outputs.get('main').state.contentHash, 'worker-hash');
    await render({ noteId: 'noteC', enabled: false });
    page.sessionStorage.setItem(STAFF_SERVER_SESSION_STORAGE_KEY, 'session2');
    await render({ noteId: 'noteC', enabled: true });
    assert.equal(calls.length, 5, 'new login retries unfinished work');
    assert.equal(calls[4].staffSessionToken, 'session2');
    await finish(4);
    assert.equal(outputs.get('main').state.status, 'synced');
    await act(async () => root.unmount()); root = null;
    page.dispatchEvent(new page.Event('online'));
    assert.equal(calls.length, 5);
  } finally {
    if (root) await act(async () => root.unmount());
    page.close();
    Object.assign(globalThis, previous);
    delete globalThis.__lessonDeliveryHookClient;
  }
});
