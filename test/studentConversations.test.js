import test from 'node:test';
import assert from 'node:assert/strict';
import { createDataService } from '../netlify/lib/serverData.mjs';
import { conversationUnread, resolveConversationStudent } from '../src/utils/studentConversations.js';
import { memoryStore } from './helpers/memoryStore.js';

const root = 'artifacts/fixture/public/data';
const student = { role: 'student', uid: 'student-user', studentId: 's1', accessCode: 'HS001', schoolCode: 'NAN' };
const admin = { role: 'admin', uid: 'admin-user' };
function fixture() {
  const store = memoryStore();
  for (const [id, code] of [['s1', 'HS001'], ['s2', 'HS002']]) store.put(`${root}/students/${id}`, {
    studentKey: id, accessCode: code, fullName: id === 's1' ? 'Học sinh một' : 'Học sinh hai', className: '7A', schoolCode: 'NAN', schoolYear: '2026-2027'
  });
  return { store, api: createDataService({ store, appId: 'fixture', now: () => 1000 }) };
}
const message = (id, body = 'Em cần bổ sung hồ sơ thế nào?') => ({ studentId: 's1', messageId: id, body });

test('opening a conversation profile uses student identity and campus, including a stale yearly record', () => {
  const students = [
    { id: 'one-old', accessCode: 'HS001', fullName: 'Trùng tên', schoolCode: 'NAN', schoolYear: '2025-2026' },
    { id: 'one-now', accessCode: 'HS001', fullName: 'Trùng tên', schoolCode: 'NAN', schoolYear: '2026-2027' },
    { id: 'other', accessCode: 'HS002', fullName: 'Trùng tên', schoolCode: 'NAN', schoolYear: '2026-2027' },
    { id: 'other-school', accessCode: 'HS001', fullName: 'Trùng tên', schoolCode: 'THD', schoolYear: '2027-2028' }
  ];
  const thread = { studentId: 'one-old', accessCode: 'HS001', schoolCode: 'NAN' };
  assert.equal(resolveConversationStudent(thread, students).id, 'one-old');
  assert.equal(resolveConversationStudent({ ...thread, studentId: 'removed' }, students).id, 'one-now');
  assert.equal(resolveConversationStudent({ ...thread, studentId: 'other' }, students).id, 'one-now', 'a reused ID cannot open a pupil with a different code');
  assert.equal(resolveConversationStudent({ ...thread, schoolCode: 'UNKNOWN' }, students), null);
  assert.equal(resolveConversationStudent({ ...thread, accessCode: '' }, students), null);
});

test('pupil and admin messages persist together, with read cursors and original letter context', async () => {
  const { store, api } = fixture();
  await api.sendConversationMessage(student, { ...message('message-one'), replyTo: { id: 'old-letter', title: 'Bổ sung hồ sơ' } });
  const threadPath = `${root}/student_conversations/HS001`;
  assert.equal(conversationUnread(store.get(threadPath), 'admin'), true);
  assert.equal(conversationUnread(store.get(threadPath), 'student'), false);
  await api.markConversationRead(admin, { threadId: 'HS001', throughSequence: 1 });
  await api.sendConversationMessage(admin, message('message-two', 'Em bổ sung ảnh khai sinh nhé.'));
  assert.equal(conversationUnread(store.get(threadPath), 'admin'), false);
  assert.equal(conversationUnread(store.get(threadPath), 'student'), true);
  assert.equal(store.get(`${threadPath}/messages/message-one`).replyTo.title, 'Bổ sung hồ sơ');
  assert.equal(store.get(`${threadPath}/messages/message-two`).senderRole, 'admin');
  assert.equal(store.get(threadPath).lastSequence, 2);
  await api.markConversationRead(student, { threadId: 'HS001', throughSequence: 2 });
  assert.equal(conversationUnread(store.get(threadPath), 'student'), false);
});

test('concurrent retries create one message; changed payload cannot reuse a send ID', async () => {
  const { store, api } = fixture();
  await Promise.all(Array.from({ length: 4 }, () => api.sendConversationMessage(student, message('retry-message'))));
  const path = `${root}/student_conversations/HS001`;
  assert.equal(store.get(path).lastSequence, 1);
  assert.equal(store.dump().filter(([key]) => key.includes('/messages/')).length, 1);
  await assert.rejects(api.sendConversationMessage(student, message('retry-message', 'Changed')), /không khớp/);
  await assert.rejects(api.sendConversationMessage(admin, message('retry-message')), /không khớp/);
  store.failCommit = true;
  await assert.rejects(api.sendConversationMessage(student, message('failed-message')), /commit failure/);
  store.failCommit = false;
  await api.sendConversationMessage(student, message('failed-message'));
  assert.equal(store.get(path).lastSequence, 2);
});

test('server rejects other recipients, other schools, forged roles, oversized content and maintenance writes', async () => {
  const { store, api } = fixture();
  await assert.rejects(api.sendConversationMessage(student, { ...message('recipient-other'), studentId: 's2' }), /gửi thay/);
  await assert.rejects(api.sendConversationMessage({ ...student, accessCode: 'HS002' }, message('recipient-code')), /Hồ sơ đã thay đổi/);
  await assert.rejects(api.sendConversationMessage({ ...student, schoolCode: 'THD' }, message('recipient-school')), /Hồ sơ đã thay đổi/);
  await assert.rejects(api.sendConversationMessage({ ...student, role: 'teacher' }, message('teacher-message')), /Chỉ học sinh và admin/);
  await assert.rejects(api.sendConversationMessage(student, message('large-message', 'x'.repeat(4001))), /4000/);
  assert.equal(store.commits, 0);
  await api.sendConversationMessage(admin, { ...message('other-student'), studentId: 's2' });
  await assert.rejects(api.markConversationRead(student, { threadId: 'HS002', throughSequence: 100 }), /chính mình/);
  store.put(`${root}/settings/global`, { maintenance: { active: true } });
  await assert.rejects(api.sendConversationMessage(student, message('maintenance-message')), /bảo trì/);
});

test('read acknowledgements never hide a newer unseen reply and never move backwards', async () => {
  const { store, api } = fixture();
  await api.sendConversationMessage(admin, message('first-reply'));
  await api.sendConversationMessage(admin, message('second-reply'));
  await api.markConversationRead(student, { threadId: 'HS001', throughSequence: 1 });
  assert.equal(conversationUnread(store.get(`${root}/student_conversations/HS001`), 'student'), true);
  await api.markConversationRead(student, { threadId: 'HS001', throughSequence: 2 });
  await api.markConversationRead(student, { threadId: 'HS001', throughSequence: 1 });
  assert.equal(store.get(`${root}/student_conversations/HS001`).studentReadSequence, 2);
  await assert.rejects(api.markConversationRead(student, { threadId: '../HS002', throughSequence: 2 }), /chính mình/);
});
