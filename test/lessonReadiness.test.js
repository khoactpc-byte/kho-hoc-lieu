import test from 'node:test';
import assert from 'node:assert/strict';
import { createLessonReadinessHandler } from '../netlify/functions/lesson-readiness.mjs';

test('diagnostic route is disabled by default and only accepts GET when enabled', async () => {
  assert.equal((await createLessonReadinessHandler({})({ httpMethod: 'GET' })).statusCode, 404);
  assert.equal((await createLessonReadinessHandler({ KHL_LESSON_PILOT_DIAGNOSTICS: 'true' })({ httpMethod: 'POST' })).statusCode, 405);
});

test('readiness reports only presence and never exposes environment secrets', async () => {
  const secret = 'private-fixture-value-not-for-output';
  const env = { KHL_LESSON_PILOT_DIAGNOSTICS: 'true', SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: secret, FIREBASE_SERVICE_ACCOUNT_JSON: secret, UNRELATED_KEY: secret };
  const result = await createLessonReadinessHandler(env)({ httpMethod: 'GET' });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.includes(secret), false);
  assert.equal(result.body.includes(env.SUPABASE_URL), false);
  assert.equal(result.body.includes('UNRELATED_KEY'), false);
  const data = JSON.parse(result.body);
  assert.equal(data.configured.FIREBASE_SERVICE_ACCOUNT_JSON, true);
  assert.equal(data.credentialsVerified, false);
  assert.deepEqual(data.missing, ['APPS_SCRIPT_URL', 'APPS_SCRIPT_CLIENT_TOKEN', 'IDENTITY_BRIDGE_TOKEN']);
});
