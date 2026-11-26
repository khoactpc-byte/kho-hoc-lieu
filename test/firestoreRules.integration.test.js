import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { learningUpdateMetadata } from '../src/utils/learningUpdates.js';

const enabled = process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:8185';
test('Firestore Rules: leases, role scopes, private answers and maintenance fence', { skip: !enabled }, async t => {
  const env = await initializeTestEnvironment({ projectId: 'demo-khl-review', firestore: {
    host: '127.0.0.1', port: 8185, rules: await readFile(new URL('../firestore.rules.secure-ready', import.meta.url), 'utf8')
  } });
  const root = 'artifacts/rules-review/public/data';
  const scope = { schoolYear: '2026-2027', schoolCode: 'NAN', grade: '6', subject: 'Toán' };
  const people = {
    admin: { role: 'admin' }, teacher: { role: 'teacher', schoolCode: 'NAN', grades: ['6'], subjects: ['Toán'] },
    student: { role: 'student', ...scope, studentId: 's1', studentIds: ['s1', 's1-old'], accessCode: 'HS001' }, thd: { role: 'thd' },
    expired: { role: 'admin' }, revoked: { role: 'admin' }
  };
  const session = who => who.padEnd(64, '0');
  const db = who => env.authenticatedContext(who, { appId: 'rules-review', sessionId: session(who) }).firestore();
  async function seed(path, data) { await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), path), data)); }
  try {
    await env.clearFirestore();
    for (const [who, identity] of Object.entries(people)) await seed(`artifacts/rules-review/server_sessions/${session(who)}`, {
      uid: who, identity, active: who !== 'revoked', expiresAt: Date.now() + (who === 'expired' ? -10000 : 120000), originalExpiresAt: Date.now() + 3600000
    });
    await seed(`${root}/settings/global`, { schoolYear: scope.schoolYear });
    await seed(`${root}/settings/thdTeachingAssignments`, { schemaVersion: 2 });
    for (const id of ['s1', 's1-old', 's2']) await seed(`${root}/students/${id}`, { ...scope, studentKey: id, fullName: id });
    await seed(`${root}/materials/safe`, { ...scope, type: 'link', studentSafe: true });
    await seed(`${root}/materials/legacy`, { ...scope, type: 'quick_quiz', quizData: { answer: 'SECRET' } });
    await seed(`${root}/materials/other`, { ...scope, subject: 'Văn', studentSafe: true });
    await seed(`${root}/lesson_quizzes/safe`, { ...scope, serverGraded: true });
    await seed(`${root}/quiz_results/result`, { ...scope, studentId: 's1', answers: ['SECRET'] });
    await seed(`${root}/lesson_progress/progress`, { ...scope, studentId: 's1' });
    await seed('artifacts/rules-review/server_quizzes/private', { answer: 'SECRET' });
    await t.test('anonymous, wrong application, expired and revoked sessions are denied', async () => {
      for (const client of [env.unauthenticatedContext().firestore(), db('expired'), db('revoked'),
        env.authenticatedContext('admin', { appId: 'other', sessionId: session('admin') }).firestore()]) {
        await assertFails(getDoc(doc(client, `${root}/students/s1`)));
      }
    });
    await t.test('students can query their historical identities and safe content only', async () => {
      const client = db('student');
      await assertSucceeds(getDoc(doc(client, `${root}/students/s1-old`)));
      await assertSucceeds(getDocs(query(collection(client, `${root}/students`), where('__name__', 'in', ['s1', 's1-old']))));
      await assertFails(getDoc(doc(client, `${root}/students/s2`)));
      await assertFails(getDocs(collection(client, `${root}/students`)));
      await assertSucceeds(getDocs(query(collection(client, `${root}/materials`), where('schoolCode', '==', 'NAN'), where('grade', '==', '6'), where('studentSafe', '==', true))));
      await assertSucceeds(getDoc(doc(client, `${root}/lesson_quizzes/safe`)));
      await assertFails(getDoc(doc(client, `${root}/materials/legacy`)));
      await assertFails(getDoc(doc(client, `${root}/quiz_results/result`)));
      await assertSucceeds(getDoc(doc(client, `${root}/lesson_progress/progress`)));
      await assertFails(getDoc(doc(client, `${root}/settings/global`)));
      await assertFails(setDoc(doc(client, `${root}/handwritten_submissions/forged`), { ...scope, studentId: 's2', teacherScore: 10 }));
    });
    await t.test('teachers are constrained by campus, grade and subject; grades use APIs', async () => {
      const client = db('teacher');
      await assertSucceeds(getDocs(query(collection(client, `${root}/students`), where('schoolCode', '==', 'NAN'), where('grade', '==', '6'))));
      await assertSucceeds(getDoc(doc(client, `${root}/materials/legacy`)));
      await assertFails(getDoc(doc(client, `${root}/materials/other`)));
      await assertSucceeds(setDoc(doc(client, `${root}/lesson_notes/new`), { ...scope, content: 'Bài học' }));
      await assertFails(setDoc(doc(client, `${root}/lesson_notes/wrong`), { ...scope, schoolCode: 'THD' }));
      await assertFails(setDoc(doc(client, `${root}/scorebooks/forged`), { ...scope, edits: { arbitrary: 10 } }));
      await assertFails(setDoc(doc(client, `${root}/materials/leak`), { ...scope, studentSafe: true, quizData: { answer: 'SECRET' } }));
      await assertFails(updateDoc(doc(client, `${root}/materials/safe`), { quizData: { answer: 'SECRET' } }));
    });
    await t.test('public learning ticker only accepts metadata matching authorized source content, including atomic lesson saves', async () => {
      const source = { ...scope, lesson: '1', content: 'PRIVATE CONTENT', updatedAt: 1000 };
      const client = db('teacher'), batch = writeBatch(client);
      batch.set(doc(client, `${root}/lesson_notes/ticker`), source);
      const metadata = learningUpdateMetadata('note', 'ticker', source);
      batch.set(doc(client, `${root}/learning_updates/note-ticker`), metadata);
      await assertSucceeds(batch.commit());
      const guest = env.unauthenticatedContext().firestore();
      await assertSucceeds(getDocs(collection(guest, `${root}/learning_updates`)));
      await assertFails(getDoc(doc(guest, `${root}/lesson_notes/ticker`)));
      for (const who of ['teacher', 'admin', 'student']) {
        await assertFails(setDoc(doc(db(who), `${root}/learning_updates/note-ticker`), { ...metadata, content: 'ANSWER KEY' }));
        await assertFails(setDoc(doc(db(who), `${root}/learning_updates/note-ticker`), { ...metadata, schoolCode: 'TQK' }));
      }
      await assertFails(setDoc(doc(db('student'), `${root}/learning_updates/note-ticker`), metadata));
      await assertFails(setDoc(doc(client, `${root}/learning_updates/note-ticker`), { ...metadata, updatedAt: 2000 }));
      await seed(`${root}/lesson_quizzes/ticker-draft`, { ...source, hasContent: true, isPublished: false, publishAt: null });
      const draft = learningUpdateMetadata('quiz', 'ticker-draft', { ...source, isPublished: false });
      await assertFails(setDoc(doc(client, `${root}/learning_updates/quiz-ticker-draft`), { ...draft, enabled: true }));
      await assertSucceeds(setDoc(doc(client, `${root}/learning_updates/quiz-ticker-draft`), draft));
    });
    await t.test('leave requests are private to their pupil and admin; submission and approval require APIs', async () => {
      for (const id of ['s1', 's2']) await seed(`${root}/student_leave_requests/leave-${id}`, { ...scope, studentId: id, status: 'pending', date: '2026-10-14', reason: 'Lý do riêng' });
      await assertSucceeds(getDoc(doc(db('student'), `${root}/student_leave_requests/leave-s1`)));
      await assertSucceeds(getDocs(query(collection(db('student'), `${root}/student_leave_requests`), where('studentId', '==', 's1'))));
      await assertFails(getDoc(doc(db('student'), `${root}/student_leave_requests/leave-s2`)));
      await assertFails(getDocs(collection(db('student'), `${root}/student_leave_requests`)));
      await assertSucceeds(getDocs(collection(db('admin'), `${root}/student_leave_requests`)));
      for (const who of ['teacher', 'thd', 'expired', 'revoked']) await assertFails(getDoc(doc(db(who), `${root}/student_leave_requests/leave-s1`)));
      for (const who of ['student', 'admin']) {
        await assertFails(setDoc(doc(db(who), `${root}/student_leave_requests/forged`), { ...scope, studentId: 's1', status: 'approved' }));
        await assertFails(updateDoc(doc(db(who), `${root}/student_leave_requests/leave-s1`), { status: 'approved' }));
      }
    });
    await t.test('private conversations are readable only by the pupil owner and admin; writes use APIs', async () => {
      for (const code of ['HS001', 'HS002']) {
        await seed(`${root}/student_conversations/${code}`, { accessCode: code, studentName: code });
        await seed(`${root}/student_conversations/${code}/messages/message-one`, { body: 'Private', sequence: 1 });
      }
      await assertSucceeds(getDoc(doc(db('student'), `${root}/student_conversations/HS001`)));
      await assertSucceeds(getDocs(collection(db('student'), `${root}/student_conversations/HS001/messages`)));
      await assertFails(getDoc(doc(db('student'), `${root}/student_conversations/HS002`)));
      await assertFails(getDocs(collection(db('student'), `${root}/student_conversations/HS002/messages`)));
      await assertFails(getDocs(collection(db('student'), `${root}/student_conversations`)));
      for (const who of ['teacher', 'thd', 'expired', 'revoked']) await assertFails(getDocs(collection(db(who), `${root}/student_conversations/HS001/messages`)));
      await assertSucceeds(getDocs(collection(db('admin'), `${root}/student_conversations`)));
      for (const who of ['student', 'admin']) await assertFails(setDoc(doc(db(who), `${root}/student_conversations/HS001/messages/forged`), { body: 'Forged admin reply', senderRole: 'admin' }));
    });
    await t.test('private server graph cannot be read even by the browser admin', async () => {
      for (const who of ['student', 'teacher', 'admin', 'thd']) await assertFails(getDoc(doc(db(who), 'artifacts/rules-review/server_quizzes/private')));
    });
    await t.test('administrator keeps immutable identity; THD settings remain scoped', async () => {
      await assertSucceeds(setDoc(doc(db('admin'), `${root}/student_sync_jobs/valid`), { studentId: 's1', status: 'pending' }));
      await assertSucceeds(setDoc(doc(db('admin'), `${root}/student_archives/archived`), { ...scope, studentKey: 'archived' }));
      await assertSucceeds(setDoc(doc(db('admin'), `${root}/students/new`), { ...scope, studentKey: 'new', fullName: 'New' }));
      await assertSucceeds(updateDoc(doc(db('admin'), `${root}/students/s1`), { fullName: 'Sửa tên' }));
      await assertFails(updateDoc(doc(db('admin'), `${root}/students/s1`), { studentKey: 'other' }));
      await assertSucceeds(updateDoc(doc(db('thd'), `${root}/settings/thdTeachingAssignments`), { updatedAt: 1 }));
      await assertFails(updateDoc(doc(db('thd'), `${root}/settings/global`), { schoolYear: 'forged' }));
      await seed(`${root}/settings/global`, { schoolYear: scope.schoolYear, adminPass: 'legacy-fixture' });
      await assertSucceeds(getDoc(doc(db('admin'), `${root}/settings/global`)));
      await assertFails(getDoc(doc(db('teacher'), `${root}/settings/global`)));
      await seed(`${root}/settings/global`, { schoolYear: scope.schoolYear });
      await assertSucceeds(getDoc(doc(db('teacher'), `${root}/settings/global`)));
    });
    await t.test('year lock and maintenance block browser writes including administrators', async () => {
      await seed(`${root}/settings/global`, { inputYearLocks: { [scope.schoolYear]: true } });
      await assertFails(setDoc(doc(db('teacher'), `${root}/lesson_notes/locked`), scope));
      await assertFails(updateDoc(doc(db('admin'), `${root}/students/s1`), { fullName: 'Locked' }));
      await seed(`${root}/settings/global`, { maintenance: { active: true } });
      await assertFails(setDoc(doc(db('admin'), `${root}/student_sync_jobs/new`), scope));
      await assertFails(updateDoc(doc(db('admin'), `${root}/settings/global`), { maintenance: { active: false } }));
      await assertFails(updateDoc(doc(db('thd'), `${root}/settings/thdTeachingAssignments`), { updatedAt: 2 }));
    });
  } finally { await env.cleanup(); }
});
