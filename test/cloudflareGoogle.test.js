import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign, createVerify } from 'node:crypto';
import { createGoogleClient } from '../cloudflare/backend/google.mjs';
const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const account = { project_id: 'fixture-project', client_email: 'fixture@fixture-project.iam.gserviceaccount.com', private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const env = { FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(account) };
const stamp = 1700000000;
const jwt = claims => {
  const text = `${Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'fixture-key' })).toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}`;
  return `${text}.${createSign('RSA-SHA256').update(text).sign(pair.privateKey).toString('base64url')}`;
};
test('custom Firebase tokens use the existing service identity, RSA signatures and bounded expiry', async () => {
  const google = createGoogleClient(env, { now: () => stamp * 1000 });
  const token = await google.auth.createCustomToken('fixture-user', { role: 'student', appId: 'fixture-app' });
  const parts = token.split('.'), claims = JSON.parse(Buffer.from(parts[1], 'base64url'));
  assert.equal(claims.uid, 'fixture-user'); assert.equal(claims.iss, account.client_email); assert.equal(claims.exp - claims.iat, 3600);
  assert.equal(createVerify('RSA-SHA256').update(parts.slice(0, 2).join('.')).verify(pair.publicKey, Buffer.from(parts[2], 'base64url')), true);
  await assert.rejects(google.auth.createCustomToken(''), { status: 400 });
});
test('Firebase ID tokens require valid signatures, audience, expiry, and a current non-revoked account', async () => {
  let disabled = false, validSince = stamp - 1;
  const calls = [];
  const google = createGoogleClient(env, { now: () => stamp * 1000, fetchImpl: async (url, options) => {
    calls.push(url); assert.equal(url.includes('netlify'), false);
    if (url.includes('/metadata/x509/')) return Response.json({ 'fixture-key': pair.publicKey.export({ type: 'spki', format: 'pem' }) });
    if (url === 'https://oauth2.googleapis.com/token') { assert.match(String(options.body), /assertion=/); return Response.json({ access_token: 'fixture-oauth', expires_in: 3600 }); }
    assert.equal(options.headers.Authorization, 'Bearer fixture-oauth');
    return Response.json({ users: [{ localId: 'fixture-user', disabled, validSince: String(validSince) }] });
  } });
  const claims = { sub: 'fixture-user', aud: account.project_id, iss: `https://securetoken.google.com/${account.project_id}`, iat: stamp - 10, exp: stamp + 3600, auth_time: stamp - 10, appId: 'fixture-app', role: 'student' };
  validSince = stamp - 20;
  assert.equal((await google.auth.verifyIdToken(jwt(claims), true)).uid, claims.sub);
  const before = calls.length;
  await assert.rejects(google.auth.verifyIdToken(jwt({ ...claims, aud: 'attacker-project' })), { status: 401 });
  await assert.rejects(google.auth.verifyIdToken(jwt({ ...claims, exp: stamp - 1 })), { status: 401 });
  const parts = jwt(claims).split('.'); parts[1] = Buffer.from(JSON.stringify({ ...claims, role: 'admin' })).toString('base64url');
  await assert.rejects(google.auth.verifyIdToken(parts.join('.')), { status: 401 }); assert.equal(calls.length, before);
  disabled = true; await assert.rejects(google.auth.verifyIdToken(jwt(claims)), { status: 401 });
  disabled = false; validSince = stamp; await assert.rejects(google.auth.verifyIdToken(jwt(claims)), { status: 401 });
});

test('streamed Firestore errors keep retry/quota codes and never become empty successful query results', async () => {
  let error = { status: 'RESOURCE_EXHAUSTED' }, status = 429;
  const google = createGoogleClient(env, { fetchImpl: async url => url === 'https://oauth2.googleapis.com/token'
    ? Response.json({ access_token: 'fixture-oauth', expires_in: 3600 }) : Response.json([{ error }], { status }) });
  await assert.rejects(google.request('https://firestore.googleapis.com/v1/fixture:runQuery'), { status: 429, code: 8 });
  error = { status: 'ABORTED' }; status = 200;
  await assert.rejects(google.request('https://firestore.googleapis.com/v1/fixture:runQuery'), { status: 503, code: 10 });
});
