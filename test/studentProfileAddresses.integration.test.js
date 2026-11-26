import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act, useState } from 'react';
import { JSDOM } from 'jsdom';

test('student and admin address forms constrain all five groups, clear children and ignore stale responses', async () => {
  const directory = await mkdtemp(resolve('node_modules/.profile-address-test-'));
  const win = new JSDOM('<div id="root"></div>', { url: 'http://localhost' }).window;
  const previous = Object.fromEntries(['window', 'document', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: win, document: win.document, localStorage: win.localStorage, IS_REACT_ACT_ENVIRONMENT: true });
  const calls = [], saves = [], notices = [];
  let resolveCanTho, holdCanTho = true, failCanTho = false;
  win.profileLocationFixture = async params => {
    calls.push(params);
    if (params.action === 'locationBootstrap') return { success: true, provinces: ['TP.HCM', 'Cần Thơ'], birthProvinces: ['TP.HCM', 'Kiên Giang'] };
    if (params.action === 'birthPlaceProvince') return { success: true, province: params.province, districts: ['Huyện A', 'Huyện B'], communesByDistrict: { [`${params.province}|||Huyện A`]: ['Xã A'], [`${params.province}|||Huyện B`]: ['Xã B'] } };
    if (params.action === 'communes') {
      if (params.province === 'Cần Thơ' && holdCanTho) return new Promise(resolve => { resolveCanTho = resolve; });
      if (params.province === 'Cần Thơ' && failCanTho) { failCanTho = false; throw new Error('Mạng gián đoạn thử nghiệm'); }
      return { success: true, items: [params.province === 'TP.HCM' ? 'Phường Chợ Lớn' : 'Phường Cần Thơ'] };
    }
    return { success: true, students: [] };
  };
  win.profileLocationSaves = saves;
  let root;
  try {
    const outfile = join(directory, 'profile.mjs');
    await build({ stdin: { contents: "export { default as Profile } from './src/components/StudentProfileModal.jsx'; export { default as useLocations } from './src/hooks/useStudentProfileLocations.js'; export { sharedStudentProfileLocationDirectory } from './src/services/studentProfileLocations.js'; export { updateStudentProfileAddressDraft, STUDENT_PROFILE_ADDRESS_GROUPS } from './src/utils/studentProfileProvinces.js'; export { default as Manager } from './src/components/HocSinhManager.jsx';", resolveDir: resolve('.'), loader: 'js' }, absWorkingDir: resolve('.'), tsconfigRaw: {}, outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'offline-address-profile', setup(builder) {
        builder.onResolve({ filter: /^firebase\/firestore$|config\/firebase$|utils\/helpers$|services\/(studentMutations|jsonpClient)(\.js)?$|^\.\/jsonpClient\.js$/ }, args => ({ path: args.path, namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => {
          let contents;
          if (args.path === 'firebase/firestore') contents = 'export const collection=(...a)=>a.join("/"),doc=collection,query=ref=>ref,where=(...a)=>a,onSnapshot=(ref,next)=>{next({docs:String(ref).endsWith("student_profile_requests")?(window.profileLocationRequests||[]).map(row=>({id:row.id,data:()=>row})):[]});return()=>{};},getDocsFromServer=async()=>({docs:[]});export const setDoc=async()=>{throw new Error("Unexpected write");};export const deleteDoc=setDoc,getDocFromServer=setDoc,runTransaction=setDoc;';
          else if (args.path.endsWith('config/firebase')) contents = 'export const db={},appId="fixture";';
          else if (args.path.endsWith('utils/helpers')) contents = 'export const postAppsScript=async()=>{throw new Error("Unexpected Sheet request");};export const IMAGE_DRIVE_FOLDER_ID="fixture";';
          else if (args.path.includes('jsonpClient')) contents = 'export const requestJsonp=(_url,params)=>window.profileLocationFixture(params);';
          else contents = 'export const saveStudentRecord=async student=>{window.profileLocationSaves.push(student);return student;};export const retryStudentSync=async()=>{};export const deleteStudentRecord=async()=>{throw new Error("Unexpected delete");};export const retryPendingStudentSync=deleteStudentRecord;';
          return { contents, loader: 'js' };
        });
      } }] });
    const { Profile, Manager, useLocations, sharedStudentProfileLocationDirectory, updateStudentProfileAddressDraft, STUDENT_PROFILE_ADDRESS_GROUPS: groups } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client');
    const fields = groups.flatMap(group => [{ key: group.province, label: group.province }, ...(group.district ? [{ key: group.district, label: group.district }] : []), { key: group.ward, label: group.ward }]);
    function Harness({ readOnly = false }) {
      const [draft, setDraft] = useState({ fullName: 'Học sinh thử nghiệm' });
      const locations = useLocations(true, draft);
      return React.createElement(Profile, { view: {
        activeStudentProfile: { id: 'test', className: '7A' }, activeStudentIsReadOnly: readOnly,
        activeStudentPendingProfileRequests: [], activeStudentPendingProfileChanges: {}, activeStudentPendingProfileFieldKeys: new Set(), activeStudentPendingProfileFieldLabels: [],
        studentProfileDraft: draft, studentProfileEditableFields: fields, studentProfileAddressFields: locations.fields,
        studentProfileProvinceDirectoryStatus: locations.status, retryStudentProfileProvinceDirectory: locations.retry,
        handleStudentProfileFieldChange: (key, value) => setDraft(previous => updateStudentProfileAddressDraft(previous, key, value)),
        STUDENT_PROFILE_IMAGE_FIELDS: [], studentProfileDocumentOverrides: {}, studentProfileImagePreviews: {}, studentProfileImages: {}, studentProfileImageAppendModes: {},
        submitStudentProfileRequest: () => {}, setShowStudentProfileModal: () => {}
      } });
    }
    const doc = win.document;
    root = createRoot(doc.getElementById('root'));
    const click = element => act(async () => element.click());
    const button = name => [...doc.querySelectorAll('button')].find(el => el.getAttribute('aria-label') === name || el.textContent.trim() === name);
    const addressTab = () => [...doc.querySelectorAll('[role="tab"]')].find(el => el.textContent.trim() === 'Địa chỉ');
    const input = label => [...doc.querySelectorAll('label')].find(el => el.firstElementChild?.textContent.trim() === label)?.querySelector('input,select');
    const choose = (label, value) => act(async () => { const field = input(label); field.value = value; field.dispatchEvent(new win.Event('change', { bubbles: true })); });
    const options = label => [...input(label).options].filter(el => el.value && !el.disabled).map(el => el.value);
    await act(async () => root.render(React.createElement(Harness)));
    await click(addressTab());
    for (const group of groups) {
      assert.equal(input(group.ward).tagName, 'SELECT'); assert.equal(input(group.ward).disabled, true);
      if (group.district) assert.equal(input(group.district).disabled, true);
    }
    for (const group of groups.filter(group => group.district)) {
      await choose(group.province, 'Tỉnh Kiên Giang');
      assert.deepEqual(options(group.district), ['Huyện A', 'Huyện B']);
      assert.equal(input(group.ward).disabled, true);
      await choose(group.district, 'Huyện A'); await choose(group.ward, 'Xã A');
      await choose(group.district, 'Huyện B');
      assert.equal(input(group.ward).value, ''); assert.deepEqual(options(group.ward), ['Xã B']);
      await choose(group.ward, 'Xã B'); await choose(group.province, 'Thành phố Hồ Chí Minh');
      assert.equal(input(group.district).value, ''); assert.equal(input(group.ward).value, '');
    }
    assert.equal(calls.filter(call => call.action === 'birthPlaceProvince' && call.province === 'Kiên Giang').length, 1, 'historical groups share public lookup requests');
    await choose('province', 'Thành phố Cần Thơ');
    assert.equal(input('ward').disabled, true);
    await choose('province', 'Thành phố Hồ Chí Minh');
    assert.deepEqual(options('ward'), ['Phường Chợ Lớn']);
    await act(async () => resolveCanTho({ success: true, items: ['Phường Cần Thơ'] }));
    assert.deepEqual(options('ward'), ['Phường Chợ Lớn'], 'late response for previous province cannot replace the current choices');
    await choose('ward', 'Phường Chợ Lớn'); await choose('householdProvince', 'Thành phố Cần Thơ');
    assert.deepEqual(options('householdWard'), ['Phường Cần Thơ']);
    assert.equal(input('ward').value, 'Phường Chợ Lớn', 'household edits leave the current address intact');
    await choose('householdWard', 'Phường Cần Thơ'); await choose('householdProvince', 'Thành phố Hồ Chí Minh');
    assert.equal(input('householdWard').value, '');

    sharedStudentProfileLocationDirectory.clear();
    await act(async () => root.render(React.createElement(Harness, { key: 'retry' })));
    await click(addressTab()); holdCanTho = false; failCanTho = true;
    await choose('province', 'Thành phố Cần Thơ');
    assert.equal(input('ward').disabled, true); assert.match(doc.body.textContent, /Mạng gián đoạn thử nghiệm/);
    await click(button('Tải lại danh mục ward'));
    assert.deepEqual(options('ward'), ['Phường Cần Thơ']); assert.equal(input('ward').disabled, false);
    await act(async () => root.render(React.createElement(Harness, { key: 'readonly', readOnly: true })));
    await click(addressTab()); for (const field of fields) assert.equal(input(field.label).disabled, true);

    await act(async () => root.render(React.createElement(Manager, { students: [{ id: 'admin', fullName: 'Học Sinh Quản Trị Thử', accessCode: 'DEMO', className: '7A', schoolYear: '2026-2027', schoolCode: 'NAN', birthProvince: 'TP.HCM', birthDistrict: 'Huyện sai cũ', birthWard: 'Xã sai cũ' }], currentSchoolYear: '2026-2027', educationLevel: 'thcs', configuredClassOptions: ['7A'], user: { uid: 'fixture' }, showNotification: (...args) => notices.push(args) })));
    await click(button('Mở hồ sơ Học Sinh Quản Trị Thử')); await click(button('Chỉnh sửa hồ sơ')); await click(addressTab());
    assert.equal(input('Huyện nơi sinh').selectedOptions[0].disabled, true);
    await choose('Tỉnh nơi sinh', 'Tỉnh Kiên Giang');
    assert.equal(input('Huyện nơi sinh').value, ''); assert.equal(input('Xã nơi sinh').value, '');
    await choose('Huyện nơi sinh', 'Huyện A'); await choose('Xã nơi sinh', 'Xã A');
    await click(button('Lưu hồ sơ'));
    assert.equal(saves.length, 1); assert.equal(saves[0].birthProvince, 'Tỉnh Kiên Giang'); assert.equal(saves[0].birthDistrict, 'Huyện A'); assert.equal(saves[0].birthWard, 'Xã A');
    win.profileLocationRequests = [{ id: 'wrong-ward', studentId: 'review', studentName: 'Học Sinh Cần Duyệt', className: '7A', changes: { birthWard: 'Xã B' }, status: 'pending' }];
    await act(async () => root.render(React.createElement(Manager, { key: 'review', initialTab: 'profileRequests', students: [{ id: 'review', fullName: 'Học Sinh Cần Duyệt', accessCode: 'DEMO2', className: '7A', schoolYear: '2026-2027', schoolCode: 'NAN', birthProvince: 'Tỉnh Kiên Giang', birthDistrict: 'Huyện A', birthWard: 'Xã A' }], currentSchoolYear: '2026-2027', educationLevel: 'thcs', user: { uid: 'fixture' }, showNotification: (...args) => notices.push(args) })));
    await click(button('Đồng ý yêu cầu này'));
    assert.equal(saves.length, 1); assert.match(notices.at(-1)[0], /không thuộc/);
    await click(button('Duyệt Xã nơi sinh'));
    assert.equal(saves.length, 1); assert.match(notices.at(-1)[0], /không thuộc/);
    await click(button('Đồng ý tất cả yêu cầu'));
    assert.equal(saves.length, 1); assert.match(notices.at(-1)[0], /không thuộc/);

  } finally {
    if (root) await act(async () => root.unmount());
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
    win.close(); await rm(directory, { recursive: true, force: true });
  }
});
