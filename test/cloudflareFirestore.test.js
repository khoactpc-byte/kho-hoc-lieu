import test from 'node:test';
import assert from 'node:assert/strict';
import { createRestFirestore, encodeValue, decodeValue, Timestamp, GeoPoint, FieldPath, FieldValue } from '../cloudflare/backend/firestore.mjs';
const project = 'fixture-project';
const root = `projects/${project}/databases/(default)/documents`;
function fixture(responder) {
  const calls = [];
  const store = createRestFirestore({ credentials: () => ({ project_id: project }), request: async (url, options = {}) => { const call = { url, body: options.body ? JSON.parse(options.body) : undefined }; calls.push(call); return responder(call, calls.length); } });
  return { store, calls };
}
test('REST values round-trip timestamps, references, bytes and nested maps without losing precision', () => {
  const { store } = fixture(() => {});
  const original = { stamp: new Timestamp(1700000000, 123456789), location: new GeoPoint(10, 106), reference: store.doc('items/a'), bytes: Buffer.from('fixture'), values: [null, true, 3, 2.5], map: { a: 'b' } };
  const value = decodeValue(encodeValue(original, store), store);
  assert.equal(value.stamp.seconds, original.stamp.seconds); assert.equal(value.stamp.nanoseconds, 123456789);
  assert.equal(value.reference.path, 'items/a'); assert.equal(value.location.latitude, 10); assert.equal(value.bytes.toString(), 'fixture'); assert.deepEqual(value.values, original.values);
  assert.throws(() => decodeValue({ integerValue: '9223372036854775807' }, store), /độ chính xác/);
});
test('queries retain filters, limits and a document cursor using Google REST only', async () => {
  const { store, calls } = fixture(() => [{ document: { name: `${root}/items/b`, fields: { grade: { stringValue: '6' } } } }]);
  const result = await store.collection('items').where('grade', '==', '6').orderBy(FieldPath.documentId()).limit(20).startAfter('a').get();
  assert.equal(result.docs[0].id, 'b'); assert.equal(result.docs[0].data().grade, '6');
  assert.equal(calls[0].url, `https://firestore.googleapis.com/v1/${root}:runQuery`);
  assert.equal(calls[0].body.structuredQuery.limit, 20);
  assert.deepEqual(calls[0].body.structuredQuery.startAt, { values: [{ referenceValue: `${root}/items/a` }], before: false });
});
test('merge writes delete fields without serializing sentinels; literal dots in FieldPath remain literal', async () => {
  const { store, calls } = fixture(() => ({}));
  await store.doc('items/a').set({ retryAt: FieldValue.delete(), stamp: new Timestamp(1, 5), nested: { kept: 1 } }, { merge: true });
  const write = calls[0].body.writes[0];
  assert.equal(write.update.fields.retryAt, undefined); assert.ok(write.update.fields.stamp.timestampValue);
  assert.ok(write.updateMask.fieldPaths.includes('`retryAt`'));
  await store.doc('items/a').update(new FieldPath('edits', 'id.with.dot'), FieldValue.delete());
  assert.deepEqual(calls[1].body.writes[0].updateMask.fieldPaths, ['`edits`.`id.with.dot`']);
  await store.doc('items/a').update({ deliverySync: { state: 'done', lockUntil: 0 } });
  assert.deepEqual(calls[2].body.writes[0].updateMask.fieldPaths, ['`deliverySync`'], 'map updates replace the map, while set merge preserves nested fields');
});

test('queue range queries order inequality fields before document IDs, including nested due times', async () => {
  const { store, calls } = fixture(() => []);
  await store.collection('jobs').where('retryAt', '<=', 1000).limit(20).get();
  assert.deepEqual(calls[0].body.structuredQuery.orderBy.map(item => item.field.fieldPath), ['`retryAt`', '__name__']);
  await store.collection('lessons').where('deliverySync.nextAttemptAt', '<=', 1000).limit(8).get();
  assert.deepEqual(calls[1].body.structuredQuery.orderBy.map(item => item.field.fieldPath), ['`deliverySync`.`nextAttemptAt`', '__name__']);
  await store.collection('jobs').where('z', '>', 1).where('a', '!=', 0).get();
  assert.deepEqual(calls[2].body.structuredQuery.orderBy.map(item => item.field.fieldPath), ['`a`', '`z`', '__name__']);
});

test('snapshot cursors include the implicit document tie-breaker and nested ordered values', async () => {
  const { store, calls } = fixture(() => []);
  await store.collection('lessons').orderBy('deliverySync.nextAttemptAt', 'desc').startAfter({ id: 'a', data: () => ({ deliverySync: { nextAttemptAt: 9 } }) }).get();
  const query = calls[0].body.structuredQuery;
  assert.deepEqual(query.orderBy.map(item => item.direction), ['DESCENDING', 'DESCENDING']);
  assert.deepEqual(query.startAt.values, [{ integerValue: '9' }, { referenceValue: `${root}/lessons/a` }]);
});
test('transactions retry aborted commits, roll back errors and never write after a failed policy check', async () => {
  let aborted = false;
  const { store, calls } = fixture(call => {
    if (call.url.endsWith(':beginTransaction')) return { transaction: 'fixture-tx' };
    if (call.url.includes('/items/a?')) return { fields: { count: { integerValue: '1' } } };
    if (call.url.endsWith(':commit') && !aborted) { aborted = true; throw Object.assign(new Error('aborted'), { code: 10 }); }
    return {};
  });
  const result = await store.runTransaction(async tx => { const previous = (await tx.get(store.doc('items/a'))).data(); tx.set(store.doc('items/a'), { count: previous.count + 1 }); return 'saved'; });
  assert.equal(result, 'saved'); assert.equal(calls.filter(call => call.url.endsWith(':commit')).length, 2); assert.equal(calls.filter(call => call.url.endsWith(':rollback')).length, 1);
  calls.length = 0;
  await assert.rejects(store.runTransaction(async tx => { tx.set(store.doc('items/a'), { count: 4 }); tx.beforeCommit(() => { throw new Error('policy changed'); }); }), /policy changed/);
  assert.equal(calls.some(call => call.url.endsWith(':commit')), false); assert.equal(calls.at(-1).url.endsWith(':rollback'), true);
});
