import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseLessonReader, readPublishedLessonIndex } from '../src/services/supabaseLessons.js';

test('Supabase lesson reader requests one published lesson and caches successful reads', async () => {
  const calls = [];
  const reader = createSupabaseLessonReader({ url: 'https://project-ref.supabase.co', key: 'publishable-key-long-enough',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, json: async () => [{ note_id: 'g7_Toán_l4', html: '<p>Bài học</p>', layout_mode: 'standard', source_updated_at: 7, updated_at: '2026-10-22T00:00:00Z', content_hash: 'reviewed-source-hash' }] };
    } });
  const first = await reader.read('g7_Toán_l4');
  const second = await reader.read('g7_Toán_l4');
  assert.equal(first.content, '<p>Bài học</p>');
  assert.equal(first.contentHash, 'reviewed-source-hash');
  assert.deepEqual(second, first);
  assert.equal(calls.length, 1);
  const request = new URL(calls[0].url);
  assert.equal(request.searchParams.get('note_id'), 'eq.g7_Toán_l4');
  assert.equal(request.searchParams.get('published'), 'eq.true');
  assert.equal(calls[0].options.headers.apikey, 'publishable-key-long-enough');
});

test('Supabase lesson reader returns null for missing configuration, invalid ids and missing rows', async () => {
  assert.equal(await createSupabaseLessonReader().read('g7_Toán_l4'), null);
  const reader = createSupabaseLessonReader({ url: 'https://project-ref.supabase.co', key: 'key',
    fetchImpl: async () => ({ ok: true, json: async () => [] }) });
  assert.equal(await reader.read('../private'), null);
  assert.equal(await reader.read('g7_Toán_l4'), null);
});

test('student notices use scoped public metadata without loading lesson bodies or answers', async () => {
  const calls = [];
  const rows = await readPublishedLessonIndex({ schoolCode: 'NAN', schoolYear: '2026-2027', grade: '6',
    fetchImpl: async url => { calls.push(url); return { ok: true, json: async () => [{ note_id: 'g6_Toán_l1', school_code: 'NAN', school_year: '2026-2027', grade: '6', subject: 'Toán', lesson: 1, source_updated_at: 123 }] }; } });
  assert.equal(rows[0].hasContent, true); assert.equal(rows[0].updatedAt, 123);
  const query = new URL(calls[0], 'https://fixture.invalid').searchParams;
  assert.equal(query.get('school_code'), 'eq.NAN'); assert.equal(query.get('school_year'), 'eq.2026-2027');
  assert.equal(query.get('grade'), 'eq.6'); assert.equal(query.get('published'), 'eq.true');
  assert.doesNotMatch(query.get('select'), /html|answer/);
  assert.deepEqual(await readPublishedLessonIndex({ grade: '6', fetchImpl: () => { throw new Error('should not run'); } }), []);
});

test('timeouts report a retryable error, external cancellation stays cancellation, and failed reads do not poison cache', async () => {
  let calls = 0;
  const reader = createSupabaseLessonReader({ url: 'https://fixture.supabase.co', key: 'fixture', timeoutMs: 10,
    fetchImpl: (_url, { signal }) => {
      calls++;
      if (calls > 1) return Promise.resolve({ ok: true, json: async () => [{ note_id: 'g6_Toán_l1', html: 'ok' }] });
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }));
    } });
  await assert.rejects(reader.read('g6_Toán_l1'), /quá lâu/);
  assert.equal((await reader.read('g6_Toán_l1')).content, 'ok'); assert.equal(calls, 2);
  const controller = new AbortController();
  const cancelled = createSupabaseLessonReader({ url: 'https://fixture.supabase.co', key: 'fixture', fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
    if (signal.aborted) reject(new DOMException('cancelled', 'AbortError'));
    else signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true });
  }) });
  const request = cancelled.read('g6_Toán_l1', { signal: controller.signal }); controller.abort();
  await assert.rejects(request, error => error.name === 'AbortError');
});

test('school-year and campus scoped reads use different cache entries and reject contradictory metadata', async () => {
  const calls = [];
  const reader = createSupabaseLessonReader({ url: 'https://fixture.supabase.co', key: 'fixture', fetchImpl: async url => {
    const query = new URL(url).searchParams; calls.push(query);
    return { ok: true, json: async () => [{ note_id: 'g6_Toán_l1', html: query.get('school_year'), school_year: query.get('school_year').slice(3), school_code: 'NAN', grade: '6' }] };
  } });
  const current = { schoolYear: '2026-2027', schoolCode: 'NAN', grade: '6' };
  assert.equal((await reader.read('g6_Toán_l1', current)).content, 'eq.2026-2027');
  assert.equal((await reader.read('g6_Toán_l1', { ...current, schoolYear: '2025-2026' })).content, 'eq.2025-2026');
  await reader.read('g6_Toán_l1', current); assert.equal(calls.length, 2);
  await assert.rejects(reader.read('g6_Toán_l1', { ...current, schoolCode: 'TQK' }), /không đúng năm học hoặc lớp/);
});
