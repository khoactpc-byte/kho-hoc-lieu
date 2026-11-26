import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { verifyWorkerIdentity, callGoogleBridge } from '../cloudflare/backend/bridge.mjs';
import { rememberLogin } from '../cloudflare/backend/remember.mjs';
const env = { APPS_SCRIPT_URL: 'https://script.google.com/macros/s/fixture/exec', APPS_SCRIPT_CLIENT_TOKEN: 'fixture-client', IDENTITY_BRIDGE_TOKEN: 'fixture-bridge' };
const pupil = { accessCode: 'HS26601', fullName: 'Fixture', className: '6A', schoolCode: 'NAN', schoolYear: '2026-2027', expiresAt: 20000 };
test('Cloudflare validates existing Google sessions directly, never sending secrets to Netlify or accepting client roles', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => { assert.equal(url, env.APPS_SCRIPT_URL); const body = JSON.parse(options.body); calls.push(body); return Response.json({ status: 'success', student: pupil }); };
  const result = await verifyWorkerIdentity({ studentSessionToken: 'fixture-session', role: 'admin', accessCode: 'HS999' }, 'student', { env, fetchImpl, now: () => 1000 });
  assert.equal(result.accessCode, pupil.accessCode); assert.equal(result.role, 'student');
  const lowerCase = await verifyWorkerIdentity({ studentSessionToken: 'fixture-session' }, 'student', { env, now: () => 1000, fetchImpl: async () => Response.json({ status: 'success', student: { ...pupil, schoolCode: 'nan' } }) });
  assert.equal(lowerCase.schoolCode, 'NAN');
  assert.deepEqual(calls[0], { action: 'validateStudentSession', studentSessionToken: 'fixture-session', clientToken: env.APPS_SCRIPT_CLIENT_TOKEN, identityBridgeToken: env.IDENTITY_BRIDGE_TOKEN });
  await assert.rejects(verifyWorkerIdentity({}, 'student', { env: {}, fetchImpl: () => { throw new Error('Must not call'); } }), { status: 401 });
  await assert.rejects(verifyWorkerIdentity({ studentSessionToken: 'fixture-session' }, 'student', { env, fetchImpl, now: () => 30000 }), { status: 401 });
  await assert.rejects(callGoogleBridge({ ...env, APPS_SCRIPT_URL: 'https://attacker.test/' }, 'validateStudentSession', {}, { fetchImpl: () => { throw new Error('Must not call'); } }), { status: 503 });
});
test('admin and teacher scopes are checked after authentication, and malformed upstream replies fail closed', async () => {
  const payload = { staffSessionToken: 'fixture-teacher' };
  const teacher = { role: 'teacher', teacherId: 't1', schoolCode: 'NAN', grades: ['6'], subjects: ['Toán'], expiresAt: 20000 };
  const options = { env, now: () => 1000, fetchImpl: async () => Response.json({ status: 'success', identity: teacher }) };
  assert.equal((await verifyWorkerIdentity(payload, 'staff', options)).teacherId, 't1');
  await assert.rejects(verifyWorkerIdentity(payload, 'admin', options), { status: 403 });
  await assert.rejects(verifyWorkerIdentity(payload, 'staff', { ...options, fetchImpl: async () => Response.json({ status: 'success', identity: { ...teacher, subjects: null } }) }), { status: 403 });
  await assert.rejects(verifyWorkerIdentity(payload, 'staff', { ...options, fetchImpl: async () => Response.json({}) }), { status: 502 });
  await assert.rejects(verifyWorkerIdentity(payload, 'staff', { ...options, fetchImpl: async () => Response.json({ status: 'error', message: 'Phiên nhân viên đã hết hạn. Hãy đăng nhập lại.' }) }), { status: 401 });
  await assert.rejects(verifyWorkerIdentity(payload, 'staff', { ...options, fetchImpl: async () => Response.json({ status: 'error', message: 'Phien nhan vien da het han hoac khong hop le. Hay dang nhap lai.' }) }), { status: 401 });
  await assert.rejects(verifyWorkerIdentity(payload, 'staff', { ...options, fetchImpl: async () => Response.json({ status: 'error', message: 'Chua cau hinh IDENTITY_BRIDGE_TOKEN.' }) }), { status: 502 });
});
test('remembered sessions use D1 hashes, survive restore and reject logout races and expired devices', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../cloudflare/backend-schema.sql', import.meta.url), 'utf8'));
  const db = { prepare(sql) { return { bind(...args) { return { first: async () => sqlite.prepare(sql).get(...args), run: async () => sqlite.prepare(sql).run(...args) }; } }; } };
  const runtime = { PROFILE_INTAKE: db };
  let time = 1000, revokeDuringRestore = false, savedToken;
  const bridge = async (action, payload) => {
    if (action === 'describeBrowserSession') return { role: 'student', rememberIdentity: { role: 'student', accessCode: pupil.accessCode } };
    assert.equal(action, 'resumeBrowserSession'); assert.equal(payload.rememberIdentity.accessCode, pupil.accessCode);
    if (revokeDuringRestore) await rememberLogin({ action: 'forget', rememberToken: savedToken }, runtime, { now: () => time });
    return { role: 'student', studentSessionToken: 'new-session', studentProfile: pupil, privateField: 'must-not-leak' };
  };
  try {
    const saved = await rememberLogin({ action: 'create', studentSessionToken: 'old-session' }, runtime, { now: () => time, bridge }); savedToken = saved.rememberToken;
    const row = sqlite.prepare('SELECT * FROM remembered_logins').get(); assert.notEqual(row.token_hash, savedToken); assert.doesNotMatch(row.identity_json, /old-session/);
    const result = await rememberLogin({ action: 'restore', rememberToken: savedToken }, runtime, { now: () => time, bridge });
    assert.equal(result.studentSessionToken, 'new-session'); assert.equal(result.privateField, undefined);
    revokeDuringRestore = true;
    await assert.rejects(rememberLogin({ action: 'restore', rememberToken: savedToken }, runtime, { now: () => time, bridge }), { status: 401 });
    time = saved.expiresAt + 1;
    await assert.rejects(rememberLogin({ action: 'restore', rememberToken: savedToken }, runtime, { now: () => time, bridge }), { status: 401 });
  } finally { sqlite.close(); }
});
