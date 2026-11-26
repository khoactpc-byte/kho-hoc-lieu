import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionHandler } from '../netlify/functions/session.mjs';
import { memoryStore } from './helpers/memoryStore.js';

test('scoped student sessions cannot renew after an admin reset, mismatched account or missing session', async () => {
  const store = memoryStore(), appId = 'fixture', id = 'a'.repeat(64), now = 100000;
  const actor = { uid: 'student-fixture', appId, sessionId: id, role: 'student', accessCode: 'HS00123', studentId: 'one', grade: '6', schoolCode: 'NAN', schoolYear: '2026-2027', sessionVersion: 1 };
  store.put(`artifacts/${appId}/public/data/students/one`, { accessCode: actor.accessCode, grade: '6', schoolCode: 'NAN', schoolYear: '2026-2027' });
  store.put(`artifacts/${appId}/server_sessions/${id}`, { uid: actor.uid, active: true, originalExpiresAt: now + 600000 });
  let account = { accessCode: actor.accessCode, accountVersion: 1 };
  const handler = createSessionHandler({ context: () => ({ store, appId, auth: { verifyIdToken: async () => actor } }), now: () => now,
    verifyStudent: async payload => { if (!payload.studentSessionToken) throw new Error('missing'); return account; } });
  const event = { httpMethod: 'POST', headers: { authorization: 'Bearer fixture' }, body: JSON.stringify({ action: 'renew', studentSessionToken: 'fixture-session' }) };
  assert.equal((await handler(event)).statusCode, 200);
  account = { ...account, accountVersion: 2 };
  const before = store.commits;
  assert.equal((await handler(event)).statusCode, 401);
  assert.equal(store.commits, before, 'a reset prevents lease extension');
  account = { accessCode: 'HS99999', accountVersion: 1 };
  assert.equal((await handler(event)).statusCode, 401);
  assert.equal((await handler({ ...event, body: JSON.stringify({ action: 'renew' }) })).statusCode, 401);
});
