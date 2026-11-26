import test from 'node:test';
import assert from 'node:assert/strict';
import { createLessonDeliveryClient, LESSON_DELIVERY_PENDING_KEY } from '../src/services/lessonDelivery.js';
import { ADMIN_SERVER_SESSION_STORAGE_KEY, STAFF_SERVER_SESSION_STORAGE_KEY } from '../src/config/sessionKeys.js';

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { values, getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const response = (noteId, status = 'synced', extra = {}) => ({ ok: true, json: async () => ({ noteId, status, ...extra }) });
function fixture(options = {}) {
  const localStorage = options.localStorage ?? memoryStorage();
  const sessionStorage = options.sessionStorage ?? memoryStorage({ [STAFF_SERVER_SESSION_STORAGE_KEY]: 'staff-old' });
  const windowObject = new EventTarget(); windowObject.navigator = { onLine: true };
  const calls = [], requests = [];
  const client = createLessonDeliveryClient({ enabled: true, windowObject, localStorage, sessionStorage,
    fetchImpl: (url, init) => {
      const waiting = deferred();
      calls.push({ url, ...init, body: JSON.parse(init.body) }); requests.push(waiting);
      return waiting.promise;
    }, ...options });
  return { client, calls, requests, localStorage, sessionStorage, windowObject };
}

test('authenticated source save and background delivery are independent; new saves coalesce and reread sessions', async () => {
  const f = fixture();
  const draft = { noteId: 'noteA', content: '<p>Private lesson</p>' };
  const saved = f.client.saveLessonSource(draft);
  assert.deepEqual(f.calls[0].body, { action: 'save', draft, staffSessionToken: 'staff-old' });
  f.requests[0].resolve(response('noteA', 'pending', { saved: true }));
  assert.equal((await saved).saved, true);
  assert.equal(f.client.notifyLessonSaved('noteA'), undefined);
  const done = f.client.retryLessonDelivery('noteA');
  assert.equal(done, f.client.retryLessonDelivery('noteA'));
  await tick();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].url, '/.netlify/functions/lesson-sync');
  assert.equal(f.calls[1].method, 'POST');
  assert.equal(f.calls[1].headers['Content-Type'], 'application/json');
  for (let i = 0; i < 4; i++) f.client.notifyLessonSaved('noteA');
  f.sessionStorage.setItem(STAFF_SERVER_SESSION_STORAGE_KEY, 'fresh-staff');
  f.requests[1].resolve(response('noteA'));
  await tick();
  assert.equal(f.calls.length, 3, 'one follow-up covers every save during the request');
  assert.equal(f.client.getLessonDeliveryState('noteA').status, 'pending');
  assert.deepEqual(f.calls[2].body, { action: 'sync', noteId: 'noteA', staffSessionToken: 'fresh-staff' });
  assert.deepEqual([...f.localStorage.values], [[LESSON_DELIVERY_PENDING_KEY, '["noteA"]']]);
  f.requests[2].resolve(response('noteA', 'synced', { published: false, contentHash: 'latest' }));
  assert.deepEqual(await done, { noteId: 'noteA', status: 'synced', syncing: false, published: false, contentHash: 'latest', error: null });
  assert.equal(f.localStorage.values.size, 0);
});

test('separate notes run independently and saves during a follow-up cannot be dropped', async () => {
  const f = fixture();
  f.client.notifyLessonSaved('noteA'); f.client.notifyLessonSaved('noteB');
  const doneA = f.client.retryLessonDelivery('noteA'), doneB = f.client.retryLessonDelivery('noteB');
  await tick();
  f.client.notifyLessonSaved('noteA');
  f.requests[0].resolve(response('noteA')); f.requests[1].resolve(response('noteB'));
  await doneB; await tick();
  f.client.notifyLessonSaved('noteA'); f.requests[2].resolve(response('noteA'));
  await tick(); assert.equal(f.calls.length, 4);
  f.requests[3].resolve(response('noteA')); await doneA;
});

test('network, HTTP, parsing and backend failures never acknowledge delivery or echo sensitive fields', async t => {
  const cases = [
    ['network', async () => { throw new Error('secret'); }],
    ['HTTP', async () => ({ ok: false, status: 403 })],
    ['JSON', async () => ({ ok: true, json: async () => { throw new Error('secret'); } })],
    ['wrong note', async () => response('noteB')],
    ['save response', async () => response('noteA', 'saved')],
    ...['error', 'stale', 'pending'].map(status => [status, async () => response('noteA', status, { error: 'secret', html: '<p>secret</p>', token: 'secret' })])
  ];
  for (const [name, fetchImpl] of cases) await t.test(name, async () => {
    const f = fixture({ fetchImpl }), seen = [];
    const stop = f.client.subscribeLessonDelivery(state => seen.push(state.status));
    f.client.subscribeLessonDelivery(() => { throw new Error('observer failed'); });
    assert.doesNotThrow(() => f.client.notifyLessonSaved('noteA'));
    const state = await f.client.retryLessonDelivery('noteA');
    assert.notEqual(state.status, 'synced'); assert.equal(seen.includes('synced'), false);
    assert.equal(JSON.stringify(state).includes('secret'), false);
    assert.deepEqual([...f.localStorage.values], [[LESSON_DELIVERY_PENDING_KEY, '["noteA"]']]);
    stop();
  });
});

test('save errors use safe Vietnamese feedback, preserve HTTP status and never queue or automatically retry a write', async t => {
  for (const [status, message] of [[401, /Phiên đăng nhập.*hết hạn/], [409, /vừa được người khác sửa/],
    [423, /đang khóa.*bảo trì/], [413, /quá lớn/], [503, /Chưa xác nhận.*đã lưu/]]) {
    await t.test(String(status), async () => {
      let calls = 0;
      const f = fixture({ fetchImpl: async () => { calls++; return { ok: false, status, json: async () => ({ error: 'secret' }) }; } });
      await assert.rejects(f.client.saveLessonSource({ noteId: 'noteA', content: 'draft' }), error => {
        assert.equal(error.status, status); assert.match(error.message, message);
        assert.match(error.message, /[Bb]ản nháp được giữ lại/); assert.doesNotMatch(error.message, /secret|request_failed/);
        return true;
      });
      assert.equal(calls, 1); assert.equal(f.localStorage.values.size, 0);
      assert.equal(f.client.getLessonDeliveryState('noteA').status, 'idle');
    });
  }
  for (const result of [response('noteA', 'pending'), response('noteA', 'error', { saved: true }), response('noteB', 'saved')]) {
    const f = fixture({ fetchImpl: async () => result });
    await assert.rejects(f.client.saveLessonSource({ noteId: 'noteA' }), /Chưa xác nhận/);
  }
});

test('timeouts cover fetch, response parsing and source saves even if abort is ignored; late success is ignored', async t => {
  for (const stage of ['fetch', 'body', 'save']) await t.test(stage, async () => {
    const timers = new Map(); let timerId = 0, init;
    const late = deferred();
    const f = fixture({ timeoutMs: 42,
      setTimeoutImpl: (callback, ms) => { assert.equal(ms, 42); timers.set(++timerId, callback); return timerId; },
      clearTimeoutImpl: id => timers.delete(id),
      fetchImpl: async (_url, options) => { init = options; return stage === 'body' ? { ok: true, json: () => late.promise } : late.promise; } });
    const work = stage === 'save' ? f.client.saveLessonSource({ noteId: 'noteA' }) : f.client.retryLessonDelivery('noteA');
    const checked = stage === 'save' ? assert.rejects(work, error => error.code === 'timeout' && /Chưa xác nhận/.test(error.message)) : work;
    await tick(); for (const callback of timers.values()) callback();
    const state = await checked;
    if (stage !== 'save') { assert.equal(state.status, 'error'); assert.equal(state.error, 'timeout'); }
    assert.equal(init.signal.aborted, true); assert.equal(timers.size, 0);
    late.resolve(stage === 'body' ? { status: 'synced', noteId: 'noteA' } : response('noteA'));
    await tick(); assert.notEqual(f.client.getLessonDeliveryState('noteA').status, 'synced');
  });
});

test('reload, login and online retries use fresh sessions and persist only pending IDs', async () => {
  const f = fixture({ localStorage: memoryStorage({ [LESSON_DELIVERY_PENDING_KEY]: '["noteA","noteB"]' }), sessionStorage: memoryStorage() });
  const release1 = f.client.start(), release2 = f.client.start();
  await tick(); assert.equal(f.calls.length, 0);
  assert.equal(f.client.getLessonDeliveryState('noteA').error, 'authentication_required');
  release1(); release1(); release2();
  f.sessionStorage.setItem(STAFF_SERVER_SESSION_STORAGE_KEY, 'login');
  const release3 = f.client.start(); await tick(); assert.equal(f.calls.length, 2);
  f.requests[0].reject(new Error('failed')); f.requests[1].resolve(response('noteB'));
  await f.client.retryLessonDelivery('noteA'); await tick();
  f.sessionStorage.removeItem(STAFF_SERVER_SESSION_STORAGE_KEY);
  f.sessionStorage.setItem(ADMIN_SERVER_SESSION_STORAGE_KEY, 'admin-fresh');
  f.windowObject.dispatchEvent(new Event('online')); await tick();
  assert.deepEqual(f.calls[2].body, { action: 'sync', noteId: 'noteA', adminSessionToken: 'admin-fresh' });
  f.requests[2].resolve(response('noteA')); await f.client.retryLessonDelivery('noteA');
  release3(); f.windowObject.dispatchEvent(new Event('online')); await tick();
  assert.equal(f.calls.length, 3); assert.equal(f.localStorage.values.size, 0);
});

test('storage denial, malformed queues, invalid IDs and offline browser stay safe', async () => {
  const denied = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('blocked'); } };
  const f = fixture({ localStorage: denied, fetchImpl: async () => response('noteA') });
  assert.equal((await f.client.retryLessonDelivery('noteA')).status, 'synced');
  const malformed = fixture({ localStorage: memoryStorage({ [LESSON_DELIVERY_PENDING_KEY]: '{bad' }) });
  const release = malformed.client.start(); release(); await tick(); assert.equal(malformed.calls.length, 0);
  malformed.client.notifyLessonSaved('<p>not-an-id</p>'); await tick(); assert.equal(malformed.calls.length, 0);
  malformed.windowObject.navigator.onLine = false;
  assert.equal((await malformed.client.retryLessonDelivery('noteA')).error, 'offline');
  assert.equal(malformed.calls.length, 0);
});

test('feature disabled means no requests or storage changes, including authenticated source saves', async () => {
  const f = fixture({ enabled: false });
  f.localStorage.setItem(LESSON_DELIVERY_PENDING_KEY, '["noteA"]');
  const release = f.client.start(); f.client.notifyLessonSaved('noteA');
  assert.equal((await f.client.retryLessonDelivery('noteA')).status, 'disabled');
  await assert.rejects(f.client.saveLessonSource({ noteId: 'noteA' }), /chưa được bật/);
  f.windowObject.dispatchEvent(new Event('online')); release(); await tick();
  assert.equal(f.calls.length, 0); assert.equal(f.localStorage.getItem(LESSON_DELIVERY_PENDING_KEY), '["noteA"]');
});
