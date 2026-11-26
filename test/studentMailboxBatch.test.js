import test from 'node:test';
import assert from 'node:assert/strict';
import { sendStudentMailboxBatch, studentMailboxFailureSummary } from '../src/services/studentMailboxBatch.js';

const letter = index => ({ student: { id: `s${index}`, fullName: `Học sinh mẫu ${index}` }, title: 'Bổ sung hồ sơ', body: 'Thiếu ảnh thẻ' });

test('a batch has no 25-letter cap and preserves the exact failure reasons and retry recipients', async () => {
  const messages = Array.from({ length: 49 }, (_, index) => letter(index));
  const all = await sendStudentMailboxBatch(messages, async () => ({ status: 'success' }));
  assert.equal(all.sentCount, 49);
  assert.deepEqual(all.failedMessages, []);
  const result = await sendStudentMailboxBatch(messages, async message => {
    if (Number(message.student.id.slice(1)) >= 25) throw new Error('Phiên admin đã hết hạn. Hãy đăng nhập lại.');
  });
  assert.equal(result.sentCount, 25);
  assert.equal(result.failedMessages.length, 24);
  assert.equal(result.failureReasons.length, 24);
  assert.equal(result.failureReasons[0].studentId, 's25');
  assert.equal(result.failureReasons[0].message, 'Phiên admin đã hết hạn. Hãy đăng nhập lại.');
  assert.equal(studentMailboxFailureSummary(result.failureReasons), '24 thư: Phiên admin đã hết hạn. Hãy đăng nhập lại.');
  const retried = [];
  await sendStudentMailboxBatch(result.failedMessages, async message => retried.push(message.student.id));
  assert.equal(retried.length, 24);
  assert.equal(retried.includes('s24'), false);
});

test('connection failures report uncertain delivery without replacing the server reason with a quota guess', async () => {
  const result = await sendStudentMailboxBatch([letter(1), letter(2)], async message => {
    if (message.student.id === 's1') throw new TypeError('Failed to fetch');
    throw new Error('Service invoked too many times: spreadsheets.');
  });
  assert.match(result.failureReasons[0].message, /thư có thể đã được xử lý.*kiểm tra hộp thư/);
  assert.equal(result.failureReasons[1].message, 'Service invoked too many times: spreadsheets.');
  assert.doesNotMatch(studentMailboxFailureSummary(result.failureReasons), /Netlify|25 thư|hết credits/);
});

test('empty batches stop before sending', async () => {
  let calls = 0;
  await assert.rejects(sendStudentMailboxBatch([], async () => { calls++; }), /Chưa có học sinh/);
  assert.equal(calls, 0);
});
