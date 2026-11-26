import test from 'node:test';
import assert from 'node:assert/strict';
import { createLessonDeliveryService } from '../netlify/lib/lessonDelivery.mjs';
import { createLessonSyncHandler } from '../netlify/functions/lesson-sync.mjs';

const id = 'g6_Toán_l1', root = 'artifacts/fixture/public/data';
const initial = { content: '<p>Bài gốc</p>', schoolCode: 'NAN', schoolYear: '2026-2027', grade: '6', subject: 'Toán', lesson: '1', layoutMode: 'auto', updatedAt: 1 };
const teacher = { role: 'teacher', teacherId: 'teacher1', schoolCode: 'NAN', grades: ['6'], subjects: ['Toán'] };
function setup({ fetchImpl, env = {} } = {}) {
  const records = new Map([[`${root}/lesson_notes/${id}`, structuredClone(initial)], [`${root}/settings/global`, { schoolYear: '2026-2027' }]]);
  const writes = [], requests = [], queries = [];
  let clock = 1800000000000;
  const snapshot = path => ({ id: path.split('/').at(-1), exists: records.has(path), data: () => structuredClone(records.get(path)) });
  const store = { doc: path => ({ path, get: async () => snapshot(path) }),
    runTransaction: async callback => { const pending = []; const result = await callback({ get: async ref => snapshot(ref.path),
      set: (ref, data) => pending.push([ref.path, data, false]), update: (ref, data) => pending.push([ref.path, data, true]) });
    for (const [path, data, merge] of pending) { records.set(path, structuredClone(merge ? { ...records.get(path), ...data } : data)); writes.push({ path, data }); } return result; },
    collection: path => ({ where: (field, operator, value) => { queries.push({ path, field, operator, value }); return { limit: count => ({ get: async () => ({ docs: [...records.keys()].filter(key => key.startsWith(`${path}/`) && records.get(key).deliverySync?.nextAttemptAt <= value).slice(0, count).map(snapshot) }) }) }; } }) };
  const service = createLessonDeliveryService({ store, appId: 'fixture', now: () => clock,
    env: { KHL_LESSON_SYNC_ENABLED: 'true', SUPABASE_URL: 'https://fixture.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'private-fixture', IDENTITY_BRIDGE_TOKEN: 'bridge-fixture', ...env },
    fetchImpl: async (url, options) => { requests.push({ url, options }); const payload = JSON.parse(options.body);
      return fetchImpl ? fetchImpl(url, options) : { ok: true, json: async () => ({ status: 'synced', noteId: id, contentHash: payload.p_public.content_hash, published: payload.p_public.published }) }; } });
  const read = () => records.get(`${root}/lesson_notes/${id}`);
  const draft = data => ({ noteId: id, ...initial, baseContent: read().content, baseLayoutMode: read().layoutMode, ...data });
  return { service, records, writes, requests, queries, read, draft, advance: n => { clock += n; } };
}

test('authenticated save commits a signed durable job; atomic RPC removes hidden answers and marks completion', async () => {
  const f = setup();
  await f.service.save(f.draft({ content: '<p>Học sinh</p><section data-lesson-answer><b>Đáp án riêng</b></section>' }), teacher);
  assert.equal(f.read().deliverySync.state, 'pending'); assert.match(f.read().deliverySync.proof, /^[a-f0-9]{64}$/);
  assert.equal(f.records.get(`${root}/learning_updates/note-${id}`).enabled, true);
  const result = await f.service.sync(id, { background: true });
  assert.equal(result.status, 'synced'); assert.equal(f.read().deliverySync.state, 'synced');
  assert.equal(f.read().deliverySync.nextAttemptAt, undefined);
  assert.equal(f.requests.length, 1); assert.match(f.requests[0].url, /\/rpc\/sync_lesson_delivery$/);
  const payload = JSON.parse(f.requests[0].options.body);
  assert.doesNotMatch(payload.p_public.html, /Đáp án riêng/); assert.match(payload.p_private.answer_html, /Đáp án riêng/);
  assert.equal(payload.p_public.published, true); assert.equal(payload.p_source_revision, f.read().deliverySync.revision);
});

test('save checks live scope, input lock, current year and concurrent edits without committing any source change', async () => {
  for (const variant of ['scope', 'lock', 'year', 'conflict', 'mode', 'canonical']) {
    const f = setup(); let draft = f.draft({ content: 'new' }); let actor = teacher;
    if (variant === 'scope') actor = { ...teacher, subjects: ['Văn'] };
    if (variant === 'lock') f.records.set(`${root}/settings/global`, { schoolYear: '2026-2027', inputYearLocks: { '2026-2027': true } });
    if (variant === 'year') draft.schoolYear = '2025-2026';
    if (variant === 'conflict') draft.baseContent = 'stale';
    if (variant === 'mode') draft.layoutMode = 'invalid';
    if (variant === 'canonical') draft.noteId = 'g7_Toán_l1';
    await assert.rejects(f.service.save(draft, actor), undefined, variant);
    assert.equal(f.writes.length, 0, variant); assert.equal(f.read().content, initial.content);
  }
});

test('unsigned or tampered queue cannot publish; deletion and restore use signed ordered versions', async () => {
  const f = setup();
  await assert.rejects(f.service.sync(id, { background: true }), /chưa được máy chủ/);
  await f.service.save(f.draft({ content: '' }), teacher);
  assert.equal(f.records.get(`${root}/learning_updates/note-${id}`).enabled, false);
  const removedRevision = f.read().deliverySync.revision;
  await f.service.sync(id, { background: true });
  assert.equal(JSON.parse(f.requests.at(-1).options.body).p_public.published, false);
  await f.service.save(f.draft({ content: initial.content }), teacher);
  assert.ok(f.read().deliverySync.revision > removedRevision);
  f.read().content = 'tampered';
  await assert.rejects(f.service.sync(id, { background: true }), /chưa được máy chủ/);
  assert.equal(f.requests.length, 1);
});

test('temporary failures keep a signed retry queue, stop after five attempts, and allow an explicit retry', async () => {
  let broken = true;
  const f = setup({ fetchImpl: async () => { if (broken) throw new Error('fixture offline'); return { ok: true, json: async () => ({ status: 'synced', noteId: id, contentHash: 'fixture', published: true }) }; } });
  await f.service.save(f.draft({ content: 'new' }), teacher);
  for (let i = 0; i < 5; i++) { assert.equal((await f.service.sync(id, { background: true })).status, 'pending'); f.advance(4000000); }
  assert.equal(f.read().content, 'new'); assert.equal(f.read().deliverySync.state, 'error');
  assert.equal(f.read().deliverySync.nextAttemptAt, undefined);
  broken = false; assert.equal((await f.service.sync(id, { actor: teacher })).status, 'synced');
});

test('completion of an older request cannot clear a newer saved job', async () => {
  let release, started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const f = setup({ fetchImpl: async (_url, options) => { started(); await new Promise(resolve => { release = resolve; });
    return { ok: true, json: async () => ({ status: 'synced', noteId: id, contentHash: JSON.parse(options.body).p_public.content_hash, published: true }) }; } });
  await f.service.save(f.draft({ content: 'version A' }), teacher);
  const pending = f.service.sync(id, { background: true }); await startedPromise;
  await f.service.save(f.draft({ content: 'version B' }), teacher); release();
  assert.equal((await pending).status, 'pending'); assert.equal(f.read().content, 'version B'); assert.equal(f.read().deliverySync.state, 'pending');
});

test('worker uses a bounded indexed due query and drops unsigned jobs into a visible error state', async () => {
  const f = setup(); f.read().deliverySync = { state: 'pending', requestId: 'untrusted', nextAttemptAt: 1 };
  const result = await f.service.drain(); assert.equal(result.processed, 1); assert.equal(result.pending, 1);
  assert.equal(f.queries[0].field, 'deliverySync.nextAttemptAt'); assert.equal(f.read().deliverySync.state, 'error');
  assert.equal(f.read().deliverySync.nextAttemptAt, undefined); assert.equal(f.requests.length, 0);
});

test('HTTP boundary rejects malformed requests, expired staff and teacher backfill before calling service', async () => {
  let called = 0;
  const handler = createLessonSyncHandler({ context: () => ({}), verifyStaff: async payload => { if (!payload.staffSessionToken) throw new Error(); return teacher; }, service: () => ({ sync: async () => { called++; return { status: 'synced' }; } }) });
  const call = body => handler({ httpMethod: 'POST', body });
  assert.equal((await call('null')).statusCode, 400);
  assert.equal((await call('{')).statusCode, 400);
  assert.equal((await call(JSON.stringify({ action: 'sync', noteId: id }))).statusCode, 401);
  assert.equal((await call(JSON.stringify({ action: 'backfill', staffSessionToken: 'fixture' }))).statusCode, 403);
  assert.equal(called, 0);
});

test('admin may fill missing legacy scope from a canonical id, without changing body or replacing declared conflicts', async () => {
  const f = setup();
  f.records.set(`${root}/lesson_notes/${id}`, { content: initial.content, updatedAt: 1 });
  await assert.rejects(f.service.sync(id, { actor: teacher }));
  const result = await f.service.sync(id, { actor: { role: 'admin' } });
  assert.equal(result.status, 'synced'); assert.equal(f.read().content, initial.content);
  assert.equal(f.read().schoolYear, '2026-2027'); assert.equal(f.read().subject, 'Toán');
  assert.ok(result.inferredFields.includes('schoolYear'));
  assert.equal((await f.service.sync(id, { background: true })).status, 'synced');
  f.records.set(`${root}/lesson_notes/${id}`, { ...initial, subject: 'Ngữ Văn' });
  await assert.rejects(f.service.sync(id, { actor: { role: 'admin' } }), /Mã bài không khớp/);
  assert.equal(f.read().subject, 'Ngữ Văn');
});

test('maintenance preserves signed jobs and automatically retries when maintenance ends', async () => {
  const f = setup(); await f.service.save(f.draft({ content: 'waiting' }), teacher);
  const signature = f.read().deliverySync.proof;
  f.records.set(`${root}/settings/global`, { schoolYear: '2026-2027', maintenance: { active: true } });
  await f.service.drain();
  assert.equal(f.read().deliverySync.state, 'pending'); assert.equal(f.read().deliverySync.proof, signature);
  assert.ok(f.read().deliverySync.nextAttemptAt > 1800000000000);
  f.advance(300001); f.records.set(`${root}/settings/global`, { schoolYear: '2026-2027' });
  await f.service.drain(); assert.equal(f.read().deliverySync.state, 'synced');
});
