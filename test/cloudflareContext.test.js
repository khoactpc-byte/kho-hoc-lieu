import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { serverContext } from '../cloudflare/backend/context.mjs';
import { CORE_ROOT } from '../cloudflare/core-domain.mjs';
test('server APIs read the current D1 profile but cannot write it through a legacy path or commit against changed core settings', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../cloudflare/core-data.sql', import.meta.url), 'utf8'));
  sqlite.exec("UPDATE core_state SET status='ready'");
  sqlite.prepare('INSERT INTO core_documents(collection_name,id,body) VALUES (?,?,?)').run('settings', 'global', JSON.stringify({ schoolYear: '2026-2027' }));
  const db = { prepare(sql) { const make = args => ({ first: async () => sqlite.prepare(sql).get(...args), all: async () => ({ results: sqlite.prepare(sql).all(...args) }) }); return { ...make([]), bind: (...args) => make(args) }; } };
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env = { PROFILE_INTAKE: db, FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: 'fixture-project', client_email: 'fixture@example.test', private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) }) };
  const previous = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, body: options.body });
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'fixture-oauth', expires_in: 3600 });
    if (url.endsWith(':beginTransaction')) return Response.json({ transaction: 'fixture-transaction' });
    return Response.json({});
  };
  try {
    const { store } = serverContext(env), settings = store.doc(`${CORE_ROOT}/settings/global`);
    assert.equal((await settings.get()).data().schoolYear, '2026-2027');
    assert.throws(() => settings.set({ schoolYear: 'bad' }), { status: 423 });
    const legacy = store.doc(`${CORE_ROOT}/scorebooks/fixture`);
    await assert.rejects(store.runTransaction(async tx => { await tx.get(settings); sqlite.exec('UPDATE core_state SET revision=revision+1'); tx.set(legacy, { score: 5 }); }), { status: 409 });
    assert.equal(calls.some(call => call.url.endsWith(':commit')), false);
    assert.equal(calls.some(call => call.url.endsWith(':rollback')), true);
    await assert.rejects(store.runTransaction(async tx => { tx.set(legacy, { score: 5 }); await tx.get(settings); }), /đọc trước khi ghi/);
  } finally { globalThis.fetch = previous; sqlite.close(); }
});
