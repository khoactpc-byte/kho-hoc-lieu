import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Firestore } from 'firebase-admin/firestore';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { memoryStore } from './helpers/memoryStore.js';
import { STUDENT_PROFILE_ADDRESS_GROUPS } from '../src/utils/studentProfileProvinces.js';

test('profile decisions permanently remove rejected/approved fields and preserve remaining proposals', async t => {
  const directory = await mkdtemp(resolve('node_modules/.profile-decisions-test-'));
  const appId = `profile-decisions-${randomUUID()}`, base = `artifacts/${appId}/public/data`;
  let store = memoryStore();
  const listeners = new Map();
  const emit = async () => { for (const [callback, ref] of listeners) callback(await ref.get()); };
  const fixture = {
    appId,
    collection: (_db, ...parts) => store.collection(parts.join('/')),
    doc: (target, ...parts) => target.doc ? target.doc(parts[0]) : store.doc(parts.join('/')),
    getDocFromServer: ref => ref.get(), getDocsFromServer: ref => ref.get(),
    where: (...args) => args, limit: value => ['__limit', value],
    query: (target, ...filters) => filters.reduce((ref, filter) => filter[0] === '__limit' ? ref.limit(filter[1]) : ref.where(...filter), target),
    runTransaction: async (_db, callback) => { const result = await store.runTransaction(callback); await emit(); return result; },
    onSnapshot: (ref, next) => { listeners.set(next, ref); ref.get().then(next); return () => listeners.delete(next); },
    setDoc: async () => { throw new Error('Unexpected direct write'); }
  };
  globalThis.__profileDecisionsFixture = fixture;
  const student = { id: 'sample', fullName: 'Học Sinh Mẫu', accessCode: 'HS90001', schoolYear: '2026-2027', className: '8A', grade: '8', schoolCode: 'NAN', status: 'active', phone: 'old-phone' };
  const requestPath = `${base}/student_profile_requests/request`, studentPath = `${base}/students/sample`;
  const payload = changes => ({ studentId: student.id, studentName: student.fullName, className: '8A', status: 'pending', createdAt: 1, changes });
  const readRequest = async () => ({ id: 'request', ...(await store.doc(requestPath).get()).data() });
  const seed = async changes => {
    await store.doc(`${base}/settings/global`).set({});
    await store.doc(studentPath).set(student);
    await store.doc(requestPath).set(payload(changes));
  };
  try {
    const outfile = join(directory, 'decisions.mjs');
    await build({ stdin: { contents: "export * from './src/services/studentMutations.js'; export * from './src/services/studentProfileDecisions.js'; export { default as Manager } from './src/components/HocSinhManager.jsx';", loader: 'js', resolveDir: resolve('.') }, absWorkingDir: resolve('.'), tsconfigRaw: {}, outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'offline-decisions', setup(builder) {
        builder.onResolve({ filter: /^firebase\/firestore$|config\/firebase$|utils\/helpers$|services\/jsonpClient$/ }, args => ({ path: args.path, namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'firebase/firestore'
          ? 'export const {collection,doc,getDocFromServer,getDocsFromServer,where,limit,query,runTransaction,onSnapshot,setDoc}=globalThis.__profileDecisionsFixture;'
          : args.path.endsWith('config/firebase') ? 'export const db={},appId=globalThis.__profileDecisionsFixture.appId;'
            : args.path.endsWith('jsonpClient') ? 'export const requestJsonp=async()=>({success:true,provinces:[],birthProvinces:[],communes:{}});'
              : 'export const IMAGE_DRIVE_FOLDER_ID="fixture",postAppsScript=async()=>({status:"success",result:{success:true}});', loader: 'js' }));
      } }] });
    const service = await import(pathToFileURL(outfile));

    await t.test('mock reproduces Firestore recursive map merging instead of masking this regression', async () => {
      await seed({ province: 'old', ward: 'old', phone: 'new-phone' });
      await store.doc(requestPath).set({ changes: { phone: 'new-phone' } }, { merge: true });
      assert.equal((await readRequest()).changes.province, 'old');
    });

    async function exerciseDecisions() {
      for (const group of STUDENT_PROFILE_ADDRESS_GROUPS) {
        const address = { [group.province]: 'Tỉnh đề nghị', ...(group.district ? { [group.district]: 'Huyện đề nghị' } : {}), [group.ward]: 'Xã đề nghị' };
        await seed({ ...address, phone: 'new-phone', fatherName: 'Cha mẫu' });
        const result = await service.rejectStudentProfileChanges(await readRequest(), group.province);
        assert.deepEqual(new Set(result.rejectedFields), new Set(Object.keys(address)), group.label);
        assert.deepEqual((await readRequest()).changes, { phone: 'new-phone', fatherName: 'Cha mẫu' });
        assert.deepEqual((await store.doc(studentPath).get()).data(), student, 'rejecting proposals must not change the saved profile');
        if (group.district) {
          await seed({ ...address, phone: 'new-phone' });
          await service.rejectStudentProfileChanges(await readRequest(), group.district);
          assert.deepEqual((await readRequest()).changes, { [group.province]: 'Tỉnh đề nghị', phone: 'new-phone' });
        }
        await seed({ ...address, phone: 'new-phone' });
        await service.rejectStudentProfileChanges(await readRequest(), group.ward);
        const withoutWard = { ...address, phone: 'new-phone' }; delete withoutWard[group.ward];
        assert.deepEqual((await readRequest()).changes, withoutWard, 'ward rejection preserves its parents');
      }
      // Every non-address type follows the same permanent removal path, including files and empty proposals.
      for (const key of ['fullName', 'birthDate', 'gender', 'identityCode', 'phone', 'birthPlaceName', 'address', 'householdAddress', 'fatherName', 'fatherBirthYear', 'fatherJob', 'fatherPhone', 'motherName', 'motherBirthYear', 'motherJob', 'motherPhone', 'portraitUrl', 'birthCertificateUrl', 'identityCardUrl', 'className', 'isClassLeader']) {
        await seed({ [key]: key === 'isClassLeader' ? false : '', retained: 'keep' });
        await service.rejectStudentProfileChanges(await readRequest(), key);
        assert.deepEqual((await readRequest()).changes, { retained: 'keep' }, key);
      }
      await seed({ hometownProvince: 'Tp viết tắt', hometownDistrict: 'Huyện sai', hometownWard: 'Xã sai', phone: 'new-phone', motherPhone: 'new-mother-phone' });
      await service.rejectStudentProfileChanges(await readRequest(), 'hometownProvince');
      const pending = await readRequest();
      const approved = await service.saveStudentRecord({ ...student, phone: pending.changes.phone }, { profileDecision: { requestId: pending.id, expectedChanges: pending.changes, remainingChanges: { motherPhone: pending.changes.motherPhone } } });
      assert.deepEqual((await readRequest()).changes, { motherPhone: 'new-mother-phone' }, 'partial approval cannot resurrect approved or rejected fields');
      const last = await readRequest();
      await service.saveStudentRecord({ ...approved, motherPhone: last.changes.motherPhone }, { profileDecision: { requestId: last.id, expectedChanges: last.changes, remainingChanges: {} } });
      assert.equal((await store.doc(requestPath).get()).exists, false, 'approve remaining proposals completes the request');
      assert.equal((await store.doc(studentPath).get()).data().hometownProvince, undefined);
    }
    await t.test('all address groups and ordinary fields survive fresh database reads after each decision', exerciseDecisions);

    await t.test('stale requests, concurrent decisions, maintenance and failed commits cannot overwrite or recreate proposals', async () => {
      await seed({ phone: 'new-phone', motherPhone: 'mother' });
      const stale = await readRequest();
      await service.rejectStudentProfileChanges(stale, 'phone');
      await assert.rejects(service.rejectStudentProfileChanges(stale, 'motherPhone'), /vừa thay đổi/);
      assert.deepEqual((await readRequest()).changes, { motherPhone: 'mother' });
      const last = await readRequest();
      await service.rejectStudentProfileChanges(last, 'motherPhone');
      await assert.rejects(service.rejectStudentProfileChanges(last), /vừa thay đổi/);
      assert.equal((await store.doc(requestPath).get()).exists, false);
      await seed({ phone: 'new-phone' });
      const request = await readRequest();
      await assert.rejects(service.rejectStudentProfileChanges({ ...request, studentId: 'other' }), /vừa thay đổi/);
      await store.doc(`${base}/settings/global`).set({ maintenance: { active: true } });
      await assert.rejects(service.rejectStudentProfileChanges(request), /bảo trì/);
      await store.doc(`${base}/settings/global`).set({});
      store.failCommit = true;
      await assert.rejects(service.rejectStudentProfileChanges(request, 'phone'), /commit failure/);
      store.failCommit = false;
      assert.deepEqual((await readRequest()).changes, request.changes);
    });

    await t.test('actual admin UI rejects all five parent groups, reloads, then approves only the remaining fields', async () => {
      const win = new JSDOM('<div id="root"></div>', { url: 'http://localhost' }).window;
      const previous = Object.fromEntries(['window', 'document', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, globalThis[key]]));
      Object.assign(globalThis, { window: win, document: win.document, localStorage: win.localStorage, IS_REACT_ACT_ENVIRONMENT: true });
      let root;
      try {
        const changes = Object.fromEntries(STUDENT_PROFILE_ADDRESS_GROUPS.flatMap(group => [group.province, group.district, group.ward].filter(Boolean).map(key => [key, 'Không hợp lệ'])));
        await seed({ ...changes, phone: 'new-phone', motherPhone: 'new-mother-phone' });
        const { createRoot } = await import('react-dom/client');
        root = createRoot(win.document.getElementById('root'));
        const notices = [];
        const render = async key => {
          const currentStudent = { id: student.id, ...(await store.doc(studentPath).get()).data() };
          await act(async () => root.render(React.createElement(service.Manager, { key, students: [currentStudent], currentSchoolYear: student.schoolYear, initialTab: 'profileRequests', user: { uid: 'fixture' }, showNotification: (...args) => notices.push(args) })));
        };
        const button = name => [...win.document.querySelectorAll('button')].find(el => el.getAttribute('aria-label') === name || el.textContent.trim() === name);
        await render('before');
        for (const label of ['Tỉnh nơi sinh', 'Tỉnh đăng ký khai sinh', 'Tỉnh quê quán', 'Tỉnh / Thành', 'Tỉnh / Thành hk']) {
          const reject = button('Từ chối ' + label);
          assert.ok(reject, label);
          assert.match(reject.title, /phụ thuộc/);
          await act(async () => reject.click());
          assert.equal(button('Từ chối ' + label), undefined);
        }
        await render('fresh-database-read');
        assert.deepEqual((await readRequest()).changes, { phone: 'new-phone', motherPhone: 'new-mother-phone' });
        assert.equal(win.document.querySelectorAll('tbody tr').length, 2);
        await act(async () => button('Duyệt Số điện thoại').click());
        assert.deepEqual((await readRequest()).changes, { motherPhone: 'new-mother-phone' });
        await render('fresh-after-partial-approval');
        await act(async () => button('Đồng ý tất cả yêu cầu').click());
        assert.equal((await store.doc(requestPath).get()).exists, false, JSON.stringify(notices));
        const saved = (await store.doc(studentPath).get()).data();
        assert.equal(saved.phone, 'new-phone'); assert.equal(saved.motherPhone, 'new-mother-phone');
        for (const key of Object.keys(changes)) assert.ok(!saved[key], key);
        assert.ok(notices.some(([text]) => /Đã duyệt 1\/1 yêu cầu/.test(text)), JSON.stringify(notices));
      } finally {
        if (root) await act(async () => root.unmount());
        win.close(); Object.assign(globalThis, previous);
      }
    });

    await t.test('the same rejection and partial approval sequence persists on the real Firestore emulator', { skip: process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8185' }, async () => {
      const emulator = new Firestore({ projectId: 'demo-khl-review', credentials: { client_email: 'emulator@example.test', private_key: 'emulator-only-placeholder' } });
      store = emulator;
      try { await exerciseDecisions(); }
      finally { await emulator.recursiveDelete(emulator.doc(`artifacts/${appId}`)); await emulator.terminate(); }
    });
  } finally {
    delete globalThis.__profileDecisionsFixture;
    await rm(directory, { recursive: true, force: true });
  }
});
