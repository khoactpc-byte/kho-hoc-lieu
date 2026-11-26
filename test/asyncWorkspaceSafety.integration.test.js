import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
async function harness(source, mocks, fixture) {
  const directory = await mkdtemp(resolve('node_modules/.audit-workspace-'));
  const page = new JSDOM('<div id="root"></div>', { url: 'https://audit.test/' }).window;
  const previous = Object.fromEntries(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT', '__auditFixture'].map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true, __auditFixture: fixture });
  let root;
  try {
    const outfile = join(directory, 'harness.mjs');
    await build({ stdin: { contents: source, resolveDir: resolve('.') }, outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', tsconfigRaw: {}, define: { 'import.meta.env.VITE_SERVER_QUIZ_ENABLED': '"true"' },
      plugins: [{ name: 'audit-fixture', setup(builder) {
        builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: 'fixture' } : undefined);
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: mocks[args.path] }));
      } }] });
    const Harness = (await import(pathToFileURL(outfile))).default;
    const { createRoot } = await import('react-dom/client');
    root = createRoot(page.document.getElementById('root'));
    return { page, render: props => act(async () => root.render(React.createElement(Harness, props))),
      async close() { await act(async () => root.unmount()); page.close(); Object.assign(globalThis, previous); await rm(directory, { recursive: true, force: true }); } };
  } catch (error) {
    if (root) await act(async () => root.unmount()); page.close(); Object.assign(globalThis, previous); await rm(directory, { recursive: true, force: true }); throw error;
  }
}

const scope = { user: { uid: 'admin' }, scoped: false, identity: { role: 'admin' }, role: 'admin', isAdmin: true, schoolYear: '2026-2027' };
const workspaceSource = `import {useWorkspaceCollections} from './src/hooks/useWorkspaceCollections';export default function Harness({scope,screens}){const f=globalThis.__auditFixture;f.status(useWorkspaceCollections(scope,f.setters,screens,f.error));return null;}`;
const workspaceMocks = {
  'firebase/firestore': 'export const onSnapshot=(...args)=>globalThis.__auditFixture.subscribe(...args);',
  '../services/collectionSubscriptions': 'export const collectionForView=(name)=>({name});',
  '../services/supabaseLessons': 'export const SUPABASE_LESSONS_ENABLED=true;export const readPublishedLessonIndex=(...args)=>globalThis.__auditFixture.lessons(...args);',
  '../services/profileIntake': `export const PROFILE_INTAKE_ENABLED=true;
    export const loadStudentProfileOverrides=(...args)=>globalThis.__auditFixture.overrides(...args);
    export const observeOwnProfileIntake=(...args)=>globalThis.__auditFixture.observe(...args);
    export const overlayStudentProfileOverrides=(rows,overrides)=>rows.map(row=>({...row,...overrides.find(item=>item.accessCode===row.accessCode)?.fields}));`
};
function workspaceFixture() {
  const feeds = [], reads = [], values = {}, notices = [], lessonReads = []; let status;
  const fixture = { setters: Object.fromEntries(['materials','notes','quizzes','quizResults','quickResults','progress','handwritten','students','admissions','attendance','profileRequests'].map(key => [key, rows => { values[key] = rows; }])),
    status: value => { status = value; }, error: message => notices.push(message),
    subscribe: (ref, next, error) => { const feed = { name: ref.name, next, error, closed: false }; feeds.push(feed); return () => { feed.closed = true; }; },
    overrides: () => { const read = deferred(); reads.push(read); return read.promise; },
    observe: next => { next([]); return () => {}; },
    lessons: () => { const read = deferred(); lessonReads.push(read); return read.promise; } };
  return { fixture, feeds, reads, values, notices, lessonReads, status: () => status };
}
const snapshot = rows => ({ docs: rows.map(({ id, ...data }) => ({ id, data: () => data })) });

test('Cloudflare profile overlays survive snapshots and stale refreshes; late responses cannot resurrect a failed feed or another session', async () => {
  const t = workspaceFixture(), f = await harness(workspaceSource, workspaceMocks, t.fixture);
  try {
    await f.render({ scope, screens: { content: false } });
    const feed = t.feeds.find(item => item.name === 'students');
    const student = { id: 'pupil', accessCode: 'HS26601', phone: 'old' };
    await act(async () => feed.next(snapshot([student])));
    assert.deepEqual(t.values.students, [], 'raw Firestore values are not published before the overlay');
    await act(async () => t.reads[0].resolve([{ accessCode: student.accessCode, fields: { phone: 'approved' } }]));
    assert.equal(t.values.students[0].phone, 'approved');
    await act(async () => feed.next(snapshot([{ ...student, fullName: 'Updated base' }])));
    assert.equal(t.values.students[0].phone, 'approved', 'another Firestore snapshot retains the approved phone');
    await act(async () => f.page.dispatchEvent(new f.page.Event('profile-intake-updated')));
    assert.equal(t.reads.length, 2, 'refreshes are serialized');
    await act(async () => t.reads[1].resolve([{ accessCode: student.accessCode, fields: { phone: 'stale refresh' } }]));
    assert.equal(t.values.students[0].phone, 'approved', 'an invalidated response cannot temporarily revert the profile');
    assert.equal(t.reads.length, 3);
    await act(async () => feed.error(new Error('Quota exceeded')));
    await act(async () => t.reads[2].resolve([{ accessCode: student.accessCode, fields: { phone: 'newest' } }]));
    assert.deepEqual(t.values.students, [], 'a late overlay cannot republish a failed roster');
    await act(async () => feed.next(snapshot([student])));
    await f.render({ scope: { ...scope, user: null }, screens: { content: false } });
    await act(async () => t.reads.at(-1).resolve([{ accessCode: student.accessCode, fields: { phone: 'old account' } }]));
    assert.deepEqual(t.values.students, []); assert.equal(feed.closed, true);
  } finally { await f.close(); }
});

test('published lesson index must finish successfully before learning is reported ready', async () => {
  const t = workspaceFixture(), f = await harness(workspaceSource, workspaceMocks, t.fixture);
  const pupilScope = { ...scope, scoped: true, role: 'student', isAdmin: false, student: { id: 'pupil', accessCode: 'HS26601' }, identity: { role: 'student' }, grade: '6', subject: 'Toán' };
  try {
    await f.render({ scope: pupilScope, screens: { content: true } });
    await act(async () => t.feeds.filter(feed => !feed.closed).forEach(feed => feed.next(snapshot([]))));
    await act(async () => t.reads[0].resolve([]));
    assert.equal(t.status().learningReady, false, 'a pending API index is not ready');
    await act(async () => t.lessonReads[0].reject(new Error('Offline')));
    assert.equal(t.status().learningReady, false, 'a failed index is not an empty loaded lesson list');
    assert.ok(t.notices.some(message => message.includes('danh mục bài học')));
    await f.render({ scope: { ...pupilScope, grade: '7' }, screens: { content: true } });
    await act(async () => { t.feeds.filter(feed => !feed.closed).forEach(feed => feed.next(snapshot([]))); t.lessonReads[1].resolve([]); });
    if (t.reads[1]) await act(async () => t.reads[1].resolve([]));
    assert.equal(t.status().learningReady, true, 'a successful empty index is a loaded index');
  } finally { await f.close(); }
});
