import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createStudentProfileLocationDirectory, assertStudentProfileAddressChanges, loadBundledStudentProfileLocations } from '../src/services/studentProfileLocations.js';
import { buildStudentProfileProvinceOptions, STUDENT_PROFILE_ADDRESS_GROUPS, updateStudentProfileAddressDraft } from '../src/utils/studentProfileProvinces.js';

const bootstrap = { success: true, provinces: ['TP.HCM', 'Cần Thơ'], birthProvinces: ['TP.HCM', 'Kiên Giang'] };
const optionsByField = buildStudentProfileProvinceOptions(bootstrap);
const birth = province => ({ success: true, province, districts: ['Huyện A', 'Huyện B'], communesByDistrict: { [`${province}|||Huyện A`]: ['Xã A'], [`${province}|||Huyện B`]: ['Xã B'] } });

test('bundled public directories make three-level and current addresses available without Apps Script', async () => {
  const previousFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async path => {
    requests.push(path);
    const data = JSON.parse(await readFile(new URL(`../public${path}`, import.meta.url), 'utf8'));
    return { ok: true, json: async () => data };
  };
  try {
    const bootstrap = await loadBundledStudentProfileLocations({ action: 'locationBootstrap' });
    assert.equal(bootstrap.birthProvinces.length, 63);
    assert.equal(bootstrap.provinces.length, 34);
    const caMau = await loadBundledStudentProfileLocations({ action: 'birthPlaceProvince', province: 'Tỉnh Cà Mau' });
    assert.ok(caMau.districts.includes('Thành phố Cà Mau'));
    assert.ok(caMau.communesByDistrict['Tỉnh Cà Mau|||Thành phố Cà Mau'].length > 0);
    const hcm = await loadBundledStudentProfileLocations({ action: 'communes', province: 'Thành phố Hồ Chí Minh' });
    assert.ok(hcm.items.includes('Phường Thuận Giao'));
    const directory = createStudentProfileLocationDirectory(loadBundledStudentProfileLocations);
    for (const province of bootstrap.provinces) {
      const result = await directory.lookup('address', province);
      assert.ok(result.items.length > 0, `${province} must have communes`);
    }
    for (const province of ['Tỉnh Khánh Hoà', 'Tỉnh Khánh Hòa']) {
      const result = await directory.lookup('address', province);
      assert.equal(result.items.length, 65);
      assert.ok(result.items.includes('Phường Đông Hải'));
      await assert.doesNotReject(assertStudentProfileAddressChanges({
        current: { householdProvince: province, householdWard: 'Phường Đông Hải' },
        draft: { householdProvince: province, householdWard: 'Phường Bắc Nha Trang' },
        editableFields: [{ key: 'householdProvince' }, { key: 'householdWard' }],
        optionsByField: buildStudentProfileProvinceOptions(bootstrap), lookup: directory.lookup
      }));
    }
    for (const province of bootstrap.birthProvinces) {
      const result = await directory.lookup('birth', province);
      assert.ok(result.districts.length > 0, `${province} must have districts`);
    }
    const thanhHoa = await directory.lookup('address', 'Tỉnh Thanh Hóa');
    assert.ok(thanhHoa.items.length > 0);
    assert.deepEqual(requests.sort(), [
      '/data/student-address-directory-locations-v2-1.json',
      '/data/student-birth-directory-locations-v2-1.json'
    ]);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('profile lookup shares simultaneous requests, uses raw province keys and separates current from historical addresses', async () => {
  const calls = [];
  const directory = createStudentProfileLocationDirectory(async params => {
    calls.push(params);
    return params.action === 'locationBootstrap' ? bootstrap : params.action === 'birthPlaceProvince' ? birth(params.province) : { success: true, items: ['Phường A'] };
  });
  const [one, two] = await Promise.all([directory.lookup('birth', 'Thành phố Hồ Chí Minh'), directory.lookup('birth', 'Tphcm')]);
  assert.equal(one, two);
  assert.equal(one.province, 'TP.HCM');
  await directory.lookup('address', 'Thành phố Hồ Chí Minh');
  assert.deepEqual(calls, [{ action: 'locationBootstrap' }, { action: 'birthPlaceProvince', province: 'TP.HCM' }, { action: 'communes', province: 'TP.HCM' }]);
});

test('failed or empty dependent directories can be retried and are never cached as valid choices', async () => {
  let calls = 0;
  const directory = createStudentProfileLocationDirectory(async ({ action, province }) => {
    if (action === 'locationBootstrap') return bootstrap;
    calls++;
    if (calls === 1) throw new Error('Mất mạng');
    if (calls === 2) return { success: true, districts: [], communesByDistrict: {} };
    return birth(province);
  });
  await assert.rejects(directory.lookup('birth', 'Tỉnh Kiên Giang'), /Mất mạng/);
  await assert.rejects(directory.lookup('birth', 'Tỉnh Kiên Giang'), /Chưa tải/);
  assert.deepEqual((await directory.lookup('birth', 'Tỉnh Kiên Giang')).districts, ['Huyện A', 'Huyện B']);
  assert.equal(calls, 3);
});

test('every historical address clears only its own district and ward when changing parent selections', () => {
  for (const group of STUDENT_PROFILE_ADDRESS_GROUPS.filter(group => group.district)) {
    const before = { [group.province]: 'Tỉnh Kiên Giang', [group.district]: 'Huyện A', [group.ward]: 'Xã A', ward: 'Phường hiện tại' };
    const next = updateStudentProfileAddressDraft(before, group.district, 'Huyện B');
    assert.equal(next[group.ward], ''); assert.equal(next[group.province], before[group.province]); assert.equal(next.ward, before.ward);
    const changedProvince = updateStudentProfileAddressDraft(before, group.province, 'Thành phố Hồ Chí Minh');
    assert.equal(changedProvince[group.district], ''); assert.equal(changedProvince[group.ward], '');
  }
});

test('all five address groups reject crossed parents but preserve unrelated edits to legacy records', async () => {
  const lookup = async (kind, province) => kind === 'birth' ? birth(province) : { items: ['Phường A'] };
  for (const group of STUDENT_PROFILE_ADDRESS_GROUPS) {
    const editableFields = [group.province, group.district, group.ward].filter(Boolean).map(key => ({ key, label: key }));
    const draft = { [group.province]: 'Thành phố Hồ Chí Minh', ...(group.district ? { [group.district]: 'Huyện A' } : {}), [group.ward]: group.district ? 'Xã A' : 'Phường A' };
    const args = { current: {}, draft, editableFields, optionsByField, lookup };
    await assert.doesNotReject(assertStudentProfileAddressChanges(args));
    await assert.rejects(assertStudentProfileAddressChanges({ ...args, draft: { ...draft, [group.ward]: group.district ? 'Xã B' : 'Phường khác' } }), /không thuộc/);
    await assert.rejects(assertStudentProfileAddressChanges({ ...args, draft: { ...draft, [group.province]: '' } }), /chọn tỉnh/);
    if (group.district) {
      await assert.rejects(assertStudentProfileAddressChanges({ ...args, draft: { ...draft, [group.district]: 'Huyện khác' } }), /quận\/huyện không thuộc/);
      await assert.rejects(assertStudentProfileAddressChanges({ ...args, draft: { ...draft, [group.district]: '' } }), /chọn quận\/huyện/);
    }
    const legacy = { [group.province]: 'Tphcm', [group.ward]: 'Dữ liệu cũ' };
    await assert.doesNotReject(assertStudentProfileAddressChanges({ ...args, current: legacy, draft: { ...legacy, phone: '0900' }, lookup: () => { throw new Error('Unrelated edits must not load locations'); } }));
  }
});
