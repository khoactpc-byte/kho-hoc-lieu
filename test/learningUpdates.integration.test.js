import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

test('ticker synchronization reads authoritative sources, updates publication state, removes deleted items and cancels stale work', async () => {
  const directory = await mkdtemp(resolve('node_modules/.updates-test-')), documents = new Map();
  const prefix = 'artifacts/test/public/data/', sourceId = prefix + 'lesson_quizzes/quiz-one', targetId = prefix + 'learning_updates/quiz-quiz-one';
  const quiz = { schoolYear: '2026-2027', schoolCode: 'NAN', grade: '7', subject: 'Toán', lesson: '1', content: 'PRIVATE', updatedAt: 1000, isPublished: true };
  let writes = 0, failBatch = false;
  globalThis.__updatesTest = { writeBatch() {
    const pending = [];
    return { set: (path, value, options) => pending.push(() => documents.set(path, options?.merge ? { ...documents.get(path), ...value } : value)),
      async commit() { if (failBatch) throw new Error('fixture commit failure'); pending.forEach(write => write()); } };
  }, async runTransaction(_db, callback) {
    const pending = [];
    await callback({ get: async path => ({ exists: () => documents.has(path), data: () => documents.get(path) }),
      set: (path, value) => pending.push(() => { writes++; documents.set(path, value); }), delete: path => pending.push(() => { writes++; documents.delete(path); }) });
    pending.forEach(write => write());
  } };
  try {
    const outfile = join(directory, 'updates.mjs');
    await build({ entryPoints: ['src/services/learningUpdates.js'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external',
      plugins: [{ name: 'offline-updates', setup(builder) {
        builder.onResolve({ filter: /^firebase\/firestore$|config\/firebase$/ }, args => ({ path: args.path, namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'firebase/firestore'
          ? 'export const doc=(_db,...parts)=>parts.join("/"),collection=()=>{},query=()=>{},orderBy=()=>{},limit=()=>{},onSnapshot=()=>{},runTransaction=globalThis.__updatesTest.runTransaction,writeBatch=globalThis.__updatesTest.writeBatch;'
          : 'export const db={},appId="test";', loader: 'js' }));
      } }] });
    const { syncLearningUpdate, saveLegacyQuizContent } = await import(pathToFileURL(outfile));
    documents.set(sourceId, quiz);
    await syncLearningUpdate('quiz', 'quiz-one');
    assert.equal(documents.get(targetId).enabled, true);
    assert.equal(JSON.stringify(documents.get(targetId)).includes('PRIVATE'), false);
    await syncLearningUpdate('quiz', 'quiz-one'); assert.equal(writes, 1, 'unchanged announcement is not rewritten');
    documents.set(sourceId, { ...quiz, isPublished: false, updatedAt: 2000 });
    await syncLearningUpdate('quiz', 'quiz-one'); assert.equal(documents.get(targetId).enabled, false);
    assert.equal(documents.get(targetId).updatedAt, 2000);
    documents.delete(sourceId);
    await syncLearningUpdate('quiz', 'quiz-one'); assert.equal(documents.has(targetId), false);
    documents.set(sourceId, quiz); const before = writes;
    let checks = 0;
    await syncLearningUpdate('quiz', 'quiz-one', () => ++checks === 1);
    assert.equal(writes, before, 'cancelled read does not publish');
    assert.equal(documents.get(sourceId).content, 'PRIVATE');
    await saveLegacyQuizContent('quiz-one', { ...quiz, updatedAt: 3000 });
    assert.equal(documents.get(targetId).updatedAt, documents.get(sourceId).updatedAt);
    const beforeFailure = structuredClone([...documents]); failBatch = true;
    await assert.rejects(saveLegacyQuizContent('quiz-one', { ...quiz, content: 'UNSAVED', updatedAt: 4000 }), /commit failure/);
    assert.deepEqual([...documents], beforeFailure, 'failed save cannot publish an announcement for an unsaved quiz');
  } finally { delete globalThis.__updatesTest; await rm(directory, { recursive: true, force: true }); }
});
