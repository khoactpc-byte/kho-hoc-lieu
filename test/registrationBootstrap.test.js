import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistrationBootstrapLoader } from '../src/features/registration/registrationBootstrap.js';

const settings = year => ({ currentSchoolYear: year, publicApiVersion: 1, schools: [{ key: 'nan', suffix: 'A', name: 'Trường mẫu' }] });
const locations = { success: true, revision: 'fixture', provinces: ['Tỉnh A'], birthProvinces: ['Tỉnh A'] };

test('registration uses lightweight configuration and bundled directories, shares requests and bounds the public cache', async () => {
  let calls = 0, localCalls = 0, stamp = 1000, finish;
  const load = createRegistrationBootstrapLoader({ now: () => stamp,
    config: () => { calls++; return new Promise(resolve => { finish = resolve; }); },
    locations: async () => { localCalls++; return locations; }, fallbackLocations: () => { throw new Error('unexpected Sheet directory request'); } });
  const first = load(), second = load();
  assert.equal(first, second);
  await Promise.resolve(); finish(settings('2026-2027'));
  const data = await first;
  assert.equal(data.config.currentSchoolYear, '2026-2027');
  assert.equal(await load(), data); assert.equal(calls, 1); assert.equal(localCalls, 1);
  const refresh = load({ force: true }); await Promise.resolve(); finish(settings('2027-2028'));
  assert.equal((await refresh).config.currentSchoolYear, '2027-2028'); assert.equal(calls, 2);
  stamp += 60001;
  const expired = load(); await Promise.resolve(); finish(settings('2028-2029'));
  assert.equal((await expired).config.currentSchoolYear, '2028-2029'); assert.equal(calls, 3);
});

test('missing bundled directories fall back to the public endpoint without inventing a year or caching failures', async () => {
  let fallback = 0, configCalls = 0, valid = false;
  const load = createRegistrationBootstrapLoader({ config: async () => { configCalls++; return valid ? settings('2026-2027') : {}; },
    locations: async () => { throw new Error('404'); }, fallbackLocations: async () => { fallback++; return locations; } });
  await assert.rejects(load(), /năm học/);
  valid = true;
  assert.equal((await load()).config.currentSchoolYear, '2026-2027');
  assert.equal(configCalls, 2); assert.equal(fallback, 2);
  const partial = createRegistrationBootstrapLoader({ config: async () => { configCalls++; return settings('2026-2027'); },
    locations: async () => ({ ...locations, birthError: 'temporary failure' }), fallbackLocations: async () => locations });
  const before = configCalls;
  await partial(); await partial();
  assert.equal(configCalls, before + 2, 'incomplete directories are retried instead of cached');
});
