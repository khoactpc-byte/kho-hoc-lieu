import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const source = readFileSync(new URL('../apps-script/code_hoclieu.gs', import.meta.url), 'utf8');
function server() {
  const context = vm.createContext({ console });
  vm.runInContext(source, context);
  context.markGeminiKeyUsed_ = () => {};
  context.markGeminiKeyError_ = () => {};
  context.getSecurityProperty_ = () => '';
  return context;
}
const textResponse = { candidates: [{ content: { parts: [{ text: 'OK' }] } }] };

test('503 provider overload moves to another model instead of cycling through every key and cools the overloaded model', () => {
  const s = server(), attempts = [], cache = new Map();
  s.CacheService = { getScriptCache: () => ({ get: key => cache.get(key), put: (key, value) => cache.set(key, value) }) };
  s.getGeminiKeyCandidates_ = () => [{ apiKey: 'first' }, { apiKey: 'second' }];
  s.callGeminiPayload_ = (_payload, model, key) => {
    attempts.push([model, key]);
    if (model === 'overloaded') throw new Error('HTTP 503 UNAVAILABLE high demand');
    return textResponse;
  };
  assert.equal(s.callGeminiPayloadFallback_({}, ['overloaded', 'available'], {}).model, 'available');
  assert.deepEqual(attempts, [['overloaded', 'first'], ['available', 'first']]);
  attempts.length = 0;
  s.callGeminiPayloadFallback_({}, ['overloaded', 'available'], {});
  assert.deepEqual(attempts, [['available', 'first']]);
  cache.clear(); attempts.length = 0;
  s.callGeminiPayloadFallback_({}, ['overloaded', 'available'], {});
  assert.equal(attempts[0][0], 'overloaded', 'newest model is retried after the temporary cooldown');
});

test('explicit quick review selects Lite and applies thinking settings compatible with each fallback model', () => {
  const s = server(), fast = { aiTask: 'lesson-review', latencyPreference: 'fast' };
  assert.equal(s.getGeminiModelOrder_('', {}, fast)[0], 'gemini-3.5-flash-lite');
  assert.equal(s.getGeminiModelOrder_('', {}, { aiTask: 'other', latencyPreference: 'fast' })[0], 'gemini-3.8-flash');
  assert.equal(s.getGeminiModelOrder_('', {}, { aiTask: 'lesson-review', latencyPreference: 'balanced' })[0], 'gemini-3.8-flash');
  s.getGeminiKeyCandidates_ = () => [{ apiKey: 'fixture' }];
  for (const model of ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-pro']) {
    let config;
    s.callGeminiPayload_ = payload => { config = payload.generationConfig; return textResponse; };
    const original = { generationConfig: { temperature: 0.2, responseSchema: { type: 'OBJECT' } } };
    s.callGeminiPayloadFallback_(original, [model], fast);
    assert.equal(config.thinkingConfig[model.startsWith('gemini-2.5') ? 'thinkingBudget' : 'thinkingLevel'],
      model.startsWith('gemini-2.5') ? 1024 : model.includes('lite') ? 'minimal' : 'low');
    assert.equal(config.responseSchema.type, 'OBJECT');
    assert.equal(original.generationConfig.thinkingConfig, undefined, 'per-model adjustments never contaminate the next fallback');
  }
});

test('subject keys, shared keys, then other subjects are eligible; disabled, capped and duplicate keys are not retried', () => {
  const s = server();
  s.readGeminiKeyRows_ = () => [
    { apiKey: 'other-key', rowNumber: 2, status: 'on', subject: 'Ngữ Văn', grade: '7', priority: 1 },
    { apiKey: 'shared-key', rowNumber: 3, status: 'on', subject: 'chung', grade: 'chung', priority: 1 },
    { apiKey: 'own-key', rowNumber: 4, status: 'on', subject: 'Toán', grade: '6', priority: 9 },
    { apiKey: 'own-key', rowNumber: 5, status: 'on', subject: 'Toán', grade: '6', priority: 10 },
    { apiKey: 'off-key', rowNumber: 6, status: 'off', subject: 'Toán', grade: '6' },
    { apiKey: 'capped-key', rowNumber: 7, status: 'on', subject: 'Toán', grade: '6', dailyLimit: 2, usedToday: 2 },
    { apiKey: 'capped-key', rowNumber: 8, status: 'on', subject: 'Ngữ Văn', grade: '6', usedToday: 0 }
  ];
  s.getSecurityProperty_ = () => 'capped-key';
  const keys = s.getGeminiKeyCandidates_({ grade: '6', subject: 'Toán' });
  assert.deepEqual(Array.from(keys, key => key.apiKey), ['own-key', 'shared-key', 'other-key']);
  assert.equal(keys[2].isSharedFallback, true);
  assert.ok(!JSON.stringify(s.getGeminiKeySource_(keys[2])).includes('other-key'));
});

test('quota on the subject key tries the same newest model using another subject key before any older model', () => {
  const s = server(), attempts = [], used = [];
  s.getGeminiKeyCandidates_ = () => [{ apiKey: 'math-key' }, { apiKey: 'literature-key' }];
  s.callGeminiPayload_ = (payload, model, key) => {
    attempts.push([model, key]);
    if (key === 'math-key') throw new Error('429 RESOURCE_EXHAUSTED');
    return textResponse;
  };
  s.markGeminiKeyUsed_ = key => used.push(key.apiKey);
  const result = s.callGeminiPayloadFallback_({}, ['newest', 'older'], {});
  assert.deepEqual(attempts, [['newest', 'math-key'], ['newest', 'literature-key']]);
  assert.equal(result.model, 'newest');
  assert.deepEqual(used, ['literature-key']);
});

test('older models are tried only after all keys fail on the newer model; bad requests stop immediately', () => {
  const s = server(), attempts = [];
  s.getGeminiKeyCandidates_ = () => [{ apiKey: 'first' }, { apiKey: 'second' }];
  s.callGeminiPayload_ = (payload, model, key) => {
    attempts.push([model, key]);
    if (model === 'newest') throw new Error('404 model not found');
    return textResponse;
  };
  assert.equal(s.callGeminiPayloadFallback_({}, ['newest', 'older'], {}).model, 'older');
  assert.deepEqual(attempts, [['newest', 'first'], ['newest', 'second'], ['older', 'first']]);
  attempts.length = 0;
  s.callGeminiPayload_ = () => { attempts.push(1); throw new Error('HTTP 400 INVALID_ARGUMENT malformed contents'); };
  assert.throws(() => s.callGeminiPayloadFallback_({}, ['newest', 'older'], {}), /malformed/);
  assert.equal(attempts.length, 1);
});

test('file fallback preserves project-bound uploads and uploads each key only once across models', () => {
  const s = server(), uploaded = [], attempts = [];
  s.getGeminiKeyCandidates_ = () => [{ apiKey: 'first' }, { apiKey: 'second' }];
  s.uploadGeminiFile_ = (name, mime, bytes, key) => { uploaded.push(key); return { uri: `file-${key}` }; };
  s.callGeminiWithFile_ = (prompt, prepared, file, model, mode, key) => {
    assert.equal(file.uri, `file-${key}`);
    attempts.push([model, key]);
    if (model === 'newest') throw new Error('429 quota');
    return 'OK';
  };
  assert.equal(s.callGeminiWithFileFallback_('', { name: 'file.pdf' }, ['newest', 'older'], '', {}).result, 'OK');
  assert.deepEqual(uploaded, ['first', 'second']);
  assert.deepEqual(attempts, [['newest', 'first'], ['newest', 'second'], ['older', 'first']]);
});

test('invalid keys are skipped across older models and provider errors cannot disclose key values', () => {
  const s = server(), attempts = [];
  const secret = 'AIzaFixtureSecretNeverExpose';
  s.getGeminiKeyCandidates_ = () => [{ apiKey: secret }, { apiKey: 'second' }];
  s.callGeminiPayload_ = (payload, model, key) => {
    attempts.push([model, key === secret ? 'invalid' : key]);
    if (key === secret) throw new Error(`API_KEY_INVALID: API key not valid ${secret}`);
    if (model === 'newest') throw new Error('429 quota');
    return textResponse;
  };
  assert.equal(s.callGeminiPayloadFallback_({}, ['newest', 'older'], {}).model, 'older');
  assert.deepEqual(attempts, [['newest', 'invalid'], ['newest', 'second'], ['older', 'second']]);
  assert.ok(!s.redactGeminiSecrets_(`invalid ${secret}`, secret).includes(secret));
});

test('native image results are accepted without requiring accompanying text; text-only models never receive image requests', () => {
  const s = server(), payload = { generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } };
  const models = s.getGeminiModelOrder_('gemini-2.5-flash', payload);
  assert.equal(models[0], 'gemini-nano-banana-2.1');
  assert.ok(models.every(model => /image|banana/.test(model)));
  s.getGeminiKeyCandidates_ = () => [{ apiKey: 'first' }];
  s.callGeminiPayload_ = () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'fixture' } }] } }] });
  assert.equal(s.callGeminiPayloadFallback_(payload, models, {}).model, models[0]);
});

test('quota cooldown is temporary and scoped to the exact key and model, then the newest model is retried', () => {
  const s = server(), cache = new Map(), calls = [];
  s.Utilities = { DigestAlgorithm: { SHA_256: 'sha256' },
    computeDigest: (algorithm, value) => Array.from(createHash(algorithm).update(value).digest()),
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url') };
  s.CacheService = { getScriptCache: () => ({ get: key => cache.get(key)?.message,
    put: (key, message, seconds) => { assert.ok(!key.includes('first-secret-key')); cache.set(key, { message, seconds }); } }) };
  s.getGeminiKeyCandidates_ = () => [{ apiKey: 'first-secret-key' }];
  s.callGeminiPayload_ = (payload, model) => { calls.push(model); if (calls.length === 1) throw new Error('429 quota'); return textResponse; };
  s.callGeminiPayloadFallback_({}, ['newest', 'older'], {});
  assert.equal([...cache.values()][0].seconds, 60);
  s.callGeminiPayloadFallback_({}, ['newest', 'older'], {});
  assert.deepEqual(calls, ['newest', 'older', 'older']);
  cache.clear();
  s.callGeminiPayloadFallback_({}, ['newest', 'older'], {});
  assert.equal(calls.at(-1), 'newest');
  s.markGeminiModelCooldown_('newest', 'first-secret-key', '429 quota. Google goi y thu lai sau 69842s.');
  assert.equal([...cache.values()][0].seconds, 21600, 'respect a long provider retry hint within the cache TTL limit');
});
