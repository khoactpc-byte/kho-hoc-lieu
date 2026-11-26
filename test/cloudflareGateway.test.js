import test from 'node:test';
import assert from 'node:assert/strict';
import { createGateway } from '../cloudflare/gateway.mjs';
import { runBackground } from '../cloudflare/backend/api.mjs';
const origin = 'https://tthtcdtrungmytay.pages.dev';
const req = (path = 'essay-work', options = {}) => new Request(`${origin}/.netlify/functions/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', origin, ...options.headers }, body: '{}', ...Object.fromEntries(Object.entries(options).filter(([key]) => key !== 'headers')) });
test('static assets bypass APIs and health identifies Cloudflare without an upstream Netlify server', async () => {
  const worker = createGateway(() => { throw new Error('Unexpected network'); });
  let count = 0;
  const env = { ASSETS: { fetch: () => { count++; return new Response('asset'); } } };
  assert.equal(await (await worker.fetch(new Request(`${origin}/assets/a.js`), env)).text(), 'asset');
  const health = await (await worker.fetch(new Request(`${origin}/.site/health`), env)).json();
  assert.equal(health.backend, 'cloudflare-workers'); assert.equal(health.authentication, 'unconfigured'); assert.equal(count, 1);
  assert.equal(health.background, 'disabled');
  const enabledHealth = await (await worker.fetch(new Request(`${origin}/.site/health`), { ...env, CLOUDFLARE_BACKGROUND_ENABLED: 'true' })).json();
  assert.equal(enabledHealth.background, 'cloudflare-cron');
});
test('legacy API paths run locally but internal jobs, unlisted paths, foreign origins and oversized bodies stay blocked', async () => {
  let calls = 0;
  const worker = createGateway(() => { calls++; throw new Error('Unexpected network'); });
  for (const path of ['essay-ai-background', 'essay-ai-scheduled', 'lesson-sync-scheduled', 'lesson-migration', 'data/other', 'data?url=https://evil.test']) assert.equal((await worker.fetch(req(path), {})).status, 404);
  assert.equal((await worker.fetch(req('data', { method: 'GET', body: undefined }), {})).status, 405);
  assert.equal((await worker.fetch(req('data', { headers: { origin: 'https://evil.test' } }), {})).status, 403);
  assert.equal((await worker.fetch(req('data', { headers: { 'Content-Type': 'text/plain' } }), {})).status, 415);
  assert.equal((await worker.fetch(req('essay-work', { body: 'a'.repeat(12001) }), {})).status, 413);
  assert.equal((await worker.fetch(req('identity', { headers: { 'Content-Length': '12001' } }), {})).status, 413);
  assert.equal(calls, 0);
});
test('unauthenticated requests fail closed without reaching Netlify or reflecting secrets and cookies', async () => {
  let calls = 0;
  const worker = createGateway(() => { calls++; throw new Error('secret-server-error'); });
  for (const endpoint of ['essay-work', 'essay-file']) {
    const response = await worker.fetch(req(endpoint, { body: JSON.stringify({ action: endpoint === 'essay-file' ? 'file' : 'status', id: 'fixture', fileId: 'fixture-file', submittedAt: 1 }), headers: { Cookie: 'private=1', 'X-Essay-Worker': 'forged' } }), {});
    assert.equal(response.status, 401); assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.has('set-cookie'), false); assert.equal(response.headers.has('access-control-allow-origin'), false);
    assert.doesNotMatch(await response.text(), /secret-server-error|private=1/);
  }
  assert.equal(calls, 0);
});
test('profile intake rejects missing sessions before reading secret configuration or data', async () => {
  const worker = createGateway(() => { throw new Error('Unexpected network'); });
  const response = await worker.fetch(new Request(`${origin}/.site/profile-intake`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'mine' }) }), {});
  assert.equal(response.status, 401);
});
test('a staged Cron Worker cannot read credentials or execute pending work before explicit activation', async () => {
  await assert.doesNotReject(runBackground({ CLOUDFLARE_BACKGROUND_ENABLED: 'false', KHL_LESSON_SYNC_ENABLED: 'true' }));
});
