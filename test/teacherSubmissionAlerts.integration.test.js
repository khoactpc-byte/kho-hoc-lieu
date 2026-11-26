import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

test('submission notifications watch only assigned feeds, deduplicate, filter scope and detach on close', async () => {
  const directory = await mkdtemp(resolve('node_modules/.submission-alerts-'));
  try {
    const outfile = join(directory, 'observer.mjs');
    await build({ stdin: { contents: "export {observeTeacherSubmissionAlerts} from './src/services/teacherSubmissionAlerts.js'; export {listeners} from 'firebase/firestore';", resolveDir: resolve('.') }, outfile,
      bundle: true, platform: 'node', format: 'esm', plugins: [{ name: 'fake-submission-feeds', setup(builder) {
        builder.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: 'firebase', namespace: 'stub' }));
        builder.onResolve({ filter: /collectionSubscriptions$/ }, () => ({ path: 'collections', namespace: 'stub' }));
        builder.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: args.path === 'firebase'
          ? 'export const listeners=[]; export function onSnapshot(ref,next,error) { const l={ref,next,error,closed:false}; listeners.push(l);return ()=>l.closed=true; }'
          : 'export const collectionForView=(name,scope)=>({name,...scope});' }));
      } }] });
    const { observeTeacherSubmissionAlerts: observe, listeners } = await import(pathToFileURL(outfile));
    const profile = { role: 'teacher', schoolCode: 'NAN', grades: ['6'], subjects: ['Toán'] };
    const updates = [], errors = [];
    const stop = observe({ user: { uid: 'teacher' }, scoped: true, identity: profile, profile, schoolYear: '2026-2027' }, d => updates.push(d), e => errors.push(e));
    assert.deepEqual(listeners.map(l => l.ref.name), ['quiz_results', 'quick_quiz_results', 'handwritten_submissions']);
    assert.ok(listeners.every(l => l.ref.subject === 'Toán' && l.ref.identity === profile));
    const data = { schoolCode: 'NAN', schoolYear: '2026-2027', grade: '6', subject: 'Toán', studentAccessCode: 'HS1', submittedAt: 1000, answers: ['private body'] };
    const docs = [ { id: 'valid', data: () => data }, { id: 'wrong-school', data: () => ({ ...data, schoolCode: 'TQK' }) }, { id: 'wrong-year', data: () => ({ ...data, schoolYear: '2025-2026' }) } ];
    listeners[0].next({ docs }); assert.equal(updates.at(-1).loading, true);
    listeners[1].next({ docs: [] }); listeners[2].next({ docs: [] });
    assert.equal(updates.at(-1).loading, false); assert.equal(updates.at(-1).results.length, 1);
    assert.equal('answers' in updates.at(-1).results[0], false, 'answers are not retained in alert state');
    listeners[0].error(new Error('unavailable')); assert.equal(errors.length, 1);
    stop(); assert.ok(listeners.every(l => l.closed)); const count = updates.length;
    listeners[0].next({ docs: [] }); assert.equal(updates.length, count);
    const before = listeners.length;
    const stopAdmin = observe({ user: { uid: 'admin' }, isAdmin: true, scoped: true, profile, schoolYear: '2026-2027' }, () => {}, () => {});
    assert.equal(listeners.length - before, 3); stopAdmin();
  } finally { await rm(directory, { recursive: true, force: true }); }
});
