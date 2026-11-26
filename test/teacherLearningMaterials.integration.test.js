import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

test('tracker subscribes every assigned grade or subject, waits for all snapshots and cancels late events', async () => {
  const directory = await mkdtemp(resolve('node_modules/.teacher-materials-test-'));
  try {
    const outfile = join(directory, 'observer.mjs');
    await build({ stdin: { contents: "export {observeTeacherLearningMaterials, observeTeacherQuizManagement} from './src/services/teacherLearningMaterials.js'; export {listeners} from 'firebase/firestore';", resolveDir: resolve('.') }, outfile,
      bundle: true, platform: 'node', format: 'esm', plugins: [{ name: 'read-only-mocks', setup(builder) {
        builder.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: 'firebase', namespace: 'stub' }));
        builder.onResolve({ filter: /collectionSubscriptions$/ }, () => ({ path: 'collections', namespace: 'stub' }));
        builder.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: args.path === 'firebase'
          ? 'export const listeners=[]; export function onSnapshot(ref,next,error) { const listener={ref,next,error,closed:false}; listeners.push(listener); return ()=>listener.closed=true; }'
          : 'export const collectionForView=(name,scope)=>({name,...scope});' }));
      } }] });
    const { observeTeacherLearningMaterials: observe, observeTeacherQuizManagement, listeners } = await import(pathToFileURL(outfile));
    const profile = { role: 'teacher', schoolCode: 'NAN', grades: ['8', '9'], subjects: ['Toán', 'Ngữ Văn'] };
    const updates = [], errors = [];
    const unsubscribe = observe({ user: { uid: 'teacher' }, scoped: false, profile, schoolYear: '2026-2027' }, data => updates.push(data), error => errors.push(error));
    assert.equal(listeners.length, 6);
    assert.deepEqual([...new Set(listeners.map(item => item.ref.grade))], ['8', '9']);
    assert.equal(updates.at(-1).loading, true);
    const docs = [{ id: 'same', data: () => ({ grade: '8', subject: 'Toán' }) }];
    listeners.slice(0, -1).forEach(item => item.next({ docs }));
    assert.equal(updates.at(-1).loading, true);
    listeners.at(-1).next({ docs });
    assert.equal(updates.at(-1).loading, false);
    assert.equal(updates.at(-1).notes.length, 1, 'overlapping query results are deduplicated');
    unsubscribe();
    const count = updates.length; listeners[0].next({ docs: [] });
    assert.equal(updates.length, count); assert.ok(listeners.every(item => item.closed));
    const second = observe({ user: { uid: 'teacher' }, scoped: true, identity: profile, profile, schoolYear: '2026-2027' }, data => updates.push(data), error => errors.push(error));
    const scopedListeners = listeners.slice(6);
    assert.equal(scopedListeners.length, 6);
    assert.deepEqual([...new Set(scopedListeners.map(item => item.ref.subject))], ['Toán', 'Ngữ Văn']);
    assert.ok(scopedListeners.every(item => item.ref.identity === profile && !item.ref.isAdmin));
    scopedListeners[0].error(new Error('unavailable'));
    assert.equal(errors.length, 1);
    second();
    const stopQuizzes = observeTeacherQuizManagement({ user: { uid: 'teacher' }, scoped: true, identity: profile, profile, schoolYear: '2026-2027' }, data => updates.push(data), error => errors.push(error));
    const quizListeners = listeners.slice(12);
    assert.equal(quizListeners.length, 7, 'three content collections per subject plus one roster');
    assert.equal(quizListeners.filter(item => item.ref.name === 'students').length, 1);
    assert.ok(quizListeners.every(item => item.ref.role === 'teacher' && !item.ref.isAdmin));
    quizListeners.slice(0, -1).forEach(item => item.next({ docs }));
    assert.equal(updates.at(-1).loading, true, 'missing-student counts wait for the roster too');
    quizListeners.at(-1).next({ docs });
    assert.equal(updates.at(-1).loading, false);
    assert.equal(updates.at(-1).students.length, 1);
    assert.equal(updates.at(-1).results.length, 1);
    stopQuizzes();
    assert.ok(quizListeners.every(item => item.closed));
    const start = listeners.length;
    const adminIdentity = { role: 'admin', uid: 'admin-one' };
    const stopAdmin = observeTeacherQuizManagement({ user: { uid: 'admin-one' }, scoped: true, identity: adminIdentity,
      isAdmin: true, profile: { ...profile, grades: ['1','2','3','4','5','6','7','8','9'] }, schoolYear: '2026-2027' }, () => {}, () => {});
    const adminListeners = listeners.slice(start);
    assert.equal(adminListeners.length, 4, 'admin uses one feed per collection instead of reopening it for every subject');
    assert.ok(adminListeners.every(item => item.ref.identity === adminIdentity && item.ref.isAdmin));
    stopAdmin(); assert.ok(adminListeners.every(item => item.closed));
  } finally { await rm(directory, { recursive: true, force: true }); }
});
