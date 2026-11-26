import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Firestore } from 'firebase-admin/firestore';
import { createDataService } from '../netlify/lib/serverData.mjs';
import { attendanceDocumentId } from '../src/utils/classNormalization.js';

const enabled = process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:8185';
test('real Firestore transactions approve leave once and preserve CP through later monitor writes', { skip: !enabled }, async () => {
  const store = new Firestore({ projectId: 'demo-khl-review', credentials: { client_email: 'emulator@example.test', private_key: 'emulator-only-placeholder' } });
  const appId = `leave-${randomUUID()}`, parent = store.doc(`artifacts/${appId}`), root = `${parent.path}/public/data`;
  const student = { id: 'student.with.dot', accessCode: 'HS00001', fullName: 'Học sinh mẫu', className: '7A', grade: '7', schoolYear: '2026-2027', schoolCode: 'NAN' };
  const leader = { ...student, id: 'monitor', accessCode: 'HS00002', isClassLeader: true };
  const actor = profile => ({ role: 'student', uid: 'fixture-student', studentId: profile.id, accessCode: profile.accessCode, grade: profile.grade, schoolYear: profile.schoolYear, schoolCode: profile.schoolCode });
  const service = createDataService({ store, appId });
  try {
    await store.doc(`${root}/settings/global`).set({ schoolYear: student.schoolYear });
    for (const profile of [student, leader]) await store.doc(`${root}/students/${profile.id}`).set(profile);
    const date = '2026-10-14', documentId = attendanceDocumentId([], { ...student, date });
    const payload = { documentId, student: { id: student.id }, date, schoolYear: student.schoolYear, schoolCode: student.schoolCode, className: student.className, status: 'KP' };
    await service.saveAttendance(actor(leader), payload);
    const submitted = await service.submitLeaveRequest(actor(student), { dates: [date], reason: 'Xin nghỉ vì bệnh' });
    const requestId = submitted.created[0].id;
    const reviews = await Promise.all([1, 2].map(index => service.reviewLeaveRequest({ role: 'admin', uid: `admin-${index}` }, { requestId, decision: 'approved', expectedVersion: 1 })));
    assert.equal(reviews.filter(result => result.replayed).length, 1);
    const daily = store.doc(`${root}/class_attendance/${documentId}`);
    const entry = (await daily.get()).data().records[student.id];
    assert.equal(entry.status, 'CP'); assert.equal(entry.reportedStatus, 'KP'); assert.equal(entry.leaveRequestId, requestId);
    const canonical = await service.saveAttendance(actor(leader), { ...payload, expectedEntry: entry });
    assert.equal(canonical.status, 'CP'); assert.equal((await daily.get()).data().records[student.id].status, 'CP');
    assert.equal((await store.doc(`${root}/student_leave_requests/${requestId}`).get()).data().status, 'approved');
  } finally { await store.recursiveDelete(parent); await store.terminate(); }
});
