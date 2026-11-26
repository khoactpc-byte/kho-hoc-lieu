import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLessonMigration } from '../netlify/lib/lessonMigration.mjs';
import { createLessonMigrationHandler } from '../netlify/functions/lesson-migration.mjs';

const noteId = 'g7_Lịchsử&ĐịaLý_l5';
const source = { schoolCode: 'NAN', schoolYear: '2026-2027', grade: '7', subject: 'Lịch sử & Địa Lý', lesson: '5',
  content: '<p>Lý thuyết</p><details data-lesson-answer><summary>Đáp án</summary><div>Riêng <div>Lồng nhau</div> Cuối đáp án</div></details><p>Kết bài</p><section data-lesson-answer data-student-visible="true">Đáp án được mở</section>',
  layoutMode: 'single', updatedAt: 123 };

function setup({ role = 'admin', responseCodes = [201, 201], enabled = true } = {}) {
  const writes = [], reads = [];
  const env = { KHL_LESSON_MIGRATION_ENABLED: String(enabled), SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'fixture-key' };
  const context = () => ({ appId: 'fixture', store: { doc: path => ({ get: async () => {
    reads.push(path); return { exists: true, data: () => source };
  } }) } });
  const handler = createLessonMigrationHandler({ context, verifyActor: async () => ({ role }), env,
    fetchImpl: async (url, options) => { writes.push({ url, row: JSON.parse(options.body) });
      const status = responseCodes.shift(); return { status, ok: status < 400 }; } });
  const call = async payload => {
    const result = await handler({ httpMethod: 'POST', body: JSON.stringify(payload) });
    return { code: result.statusCode, data: JSON.parse(result.body) };
  };
  return { call, writes, reads, env };
}

test('nested hidden answers remain complete and only released answers remain public', () => {
  const prepared = prepareLessonMigration(noteId, source);
  assert.match(prepared.privateRow.answer_html, /Lồng nhau.*Cuối đáp án/);
  assert.doesNotMatch(prepared.publicRow.html, /Riêng|Lồng nhau|Cuối đáp án/);
  assert.match(prepared.publicRow.html, /Kết bài/);
  assert.match(prepared.publicRow.html, /Đáp án được mở/);
  assert.equal(prepared.publicRow.layout_mode, 'single');
  assert.equal(prepared.publicRow.published, false);
  assert.equal(prepared.report.hiddenSections, 1);
  assert.throws(() => prepareLessonMigration(noteId, { ...source, schoolYear: '2026-2028' }), /năm/);
});

test('preview reads one lesson and needs no Supabase key or external write', async () => {
  const { call, env, writes, reads } = setup(); delete env.SUPABASE_SERVICE_ROLE_KEY;
  const preview = await call({ action: 'preview', noteId });
  assert.equal(preview.code, 200); assert.equal(preview.data.status, 'preview');
  assert.equal(writes.length, 0); assert.equal(reads.length, 1);
});

test('disabled rollout, wrong role and unreviewed content never write to Supabase', async () => {
  for (const [config, payload, code] of [
    [{ enabled: false }, { action: 'preview', noteId }, 503],
    [{ role: 'teacher' }, { action: 'stage', noteId }, 403],
    [{}, { action: 'stage', noteId, sourceHash: 'stale' }, 409],
    [{}, { action: 'delete', noteId }, 400]
  ]) {
    const { call, writes } = setup(config);
    assert.equal((await call(payload)).code, code); assert.equal(writes.length, 0);
  }
});

test('stage preserves original content and inserts an unpublished pair from reviewed source', async () => {
  const original = JSON.stringify(source), { call, writes } = setup();
  const preview = await call({ action: 'preview', noteId });
  const result = await call({ action: 'stage', noteId, sourceHash: preview.data.report.sourceHash });
  assert.equal(result.code, 200); assert.equal(result.data.status, 'staged');
  assert.equal(writes.length, 2); assert.equal(writes[0].row.published, false);
  assert.match(writes[1].row.answer_html, /Cuối đáp án/);
  assert.equal(JSON.stringify(source), original);
});

test('duplicate destination is not overwritten and private save failure is reported as incomplete', async () => {
  for (const [codes, status, count] of [[[409], 409, 1], [[201, 500], 502, 2]]) {
    const { call, writes } = setup({ responseCodes: codes });
    const result = await call({ action: 'stage', noteId, sourceHash: prepareLessonMigration(noteId, source).report.sourceHash });
    assert.equal(result.code, status); assert.equal(writes.length, count);
    if (status === 502) { assert.equal(result.data.status, 'incomplete'); assert.equal(result.data.published, false); }
  }
});

test('pilot scope blocks other lessons before any reads and verification detects mismatches without writes', async () => {
  const fixture = setup(); fixture.env.KHL_LESSON_MIGRATION_NOTE_ID = 'g6_Toán_l1';
  assert.equal((await fixture.call({ action: 'preview', noteId })).code, 403);
  assert.equal(fixture.reads.length, 0); assert.equal(fixture.writes.length, 0);
  const prepared = prepareLessonMigration(noteId, source);
  for (const changed of [false, true]) {
    const calls = [];
    const handler = createLessonMigrationHandler({ context: () => ({ appId: 'fixture', store: { doc: () => ({ get: async () => ({ exists: true, data: () => source }) }) } }),
      verifyActor: async () => ({ role: 'admin' }), env: { KHL_LESSON_MIGRATION_ENABLED: 'true', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'fixture' },
      fetchImpl: async (url, options) => { calls.push(options); return { ok: true, json: async () => [url.includes('lesson_public?') ? { ...prepared.publicRow, html: changed ? 'changed' : prepared.publicRow.html } : prepared.privateRow] }; } });
    const result = await handler({ httpMethod: 'POST', body: JSON.stringify({ action: 'verify', noteId, sourceHash: prepared.report.sourceHash }) });
    assert.equal(result.statusCode, changed ? 409 : 200);
    assert.equal(JSON.parse(result.body).privateMatches, true);
    assert.ok(calls.every(options => !options.method && !options.body));
  }
});

test('publication requires matching stored student and teacher bodies and patches only the chosen unpublished row', async () => {
  const prepared = prepareLessonMigration(noteId, source);
  for (const variant of ['valid', 'public-mismatch', 'private-mismatch', 'missing', 'already-published', 'race', 'stale-source']) {
    const calls = [];
    const publicRow = { ...prepared.publicRow, ...(variant === 'public-mismatch' ? { html: 'different' } : {}), published: variant === 'already-published' };
    const privateRow = { ...prepared.privateRow, ...(variant === 'private-mismatch' ? { answer_html: 'different' } : {}) };
    const handler = createLessonMigrationHandler({ context: () => ({ appId: 'fixture', store: { doc: () => ({ get: async () => ({ exists: true, data: () => source }) }) } }),
      verifyActor: async () => ({ role: 'admin' }), env: { KHL_LESSON_MIGRATION_ENABLED: 'true', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'fixture' },
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        if (options.method === 'PATCH') return { ok: true, json: async () => variant === 'race' ? [] : [{ note_id: noteId, content_hash: prepared.report.sourceHash, published: true }] };
        return { ok: true, json: async () => variant === 'missing' && url.includes('lesson_private?') ? [] : [url.includes('lesson_public?') ? publicRow : privateRow] };
      } });
    const result = await handler({ httpMethod: 'POST', body: JSON.stringify({ action: 'publish', noteId, sourceHash: variant === 'stale-source' ? 'old' : prepared.report.sourceHash }) });
    assert.equal(result.statusCode, ['valid', 'already-published'].includes(variant) ? 200 : 409, variant);
    const writes = calls.filter(call => call.options.method);
    assert.equal(writes.length, ['valid', 'race'].includes(variant) ? 1 : 0, variant);
    if (writes.length) {
      assert.deepEqual(JSON.parse(writes[0].options.body), { published: true });
      const query = new URL(writes[0].url).searchParams;
      assert.equal(query.get('note_id'), `eq.${noteId}`); assert.equal(query.get('published'), 'eq.false');
      assert.equal(query.get('content_hash'), `eq.${prepared.report.sourceHash}`);
    }
  }
  const teacher = setup({ role: 'teacher' });
  assert.equal((await teacher.call({ action: 'publish', noteId })).code, 403);
  assert.equal(teacher.writes.length, 0);
});
