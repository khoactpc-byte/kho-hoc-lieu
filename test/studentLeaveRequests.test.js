import test from 'node:test';
import assert from 'node:assert/strict';
import { createDataService } from '../netlify/lib/serverData.mjs';
import { leaveDateRange, leaveRequestId, leaveReviewDates, LEAVE_REQUEST_COLLECTION } from '../src/utils/studentLeaveRequests.js';
import { attendanceDocumentId } from '../src/utils/classNormalization.js';
import { memoryStore } from './helpers/memoryStore.js';

const root = 'artifacts/leave-test/public/data';
const student = { id: 'pupil.with.dot', accessCode: 'HS25601', fullName: 'Nguyễn Văn An', className: '7A', grade: '7', schoolCode: 'NAN', schoolYear: '2026-2027' };
const actor = { role: 'student', uid: 'student-user', studentId: student.id, accessCode: student.accessCode, schoolCode: student.schoolCode, schoolYear: student.schoolYear, grade: student.grade };
const admin = { role: 'admin', uid: 'admin-user' };
const date = '2026-10-14';
function fixture() {
  const store = memoryStore();
  store.put(`${root}/students/${student.id}`, student);
  store.put(`${root}/settings/global`, { schoolYear: student.schoolYear });
  const service = createDataService({ store, appId: 'leave-test', now: () => 1000 + store.commits });
  const id = leaveRequestId({ ...student, studentId: student.id, date });
  const dailyId = attendanceDocumentId([], { ...student, date });
  const read = () => store.get(`${root}/${LEAVE_REQUEST_COLLECTION}/${id}`);
  const submit = (payload = { dates: [date], reason: 'Em bị sốt, xin nghỉ học.' }) => service.submitLeaveRequest(actor, payload);
  const review = (decision = 'approved', version = read()?.version) => service.reviewLeaveRequest(admin, { requestId: id, decision, expectedVersion: version });
  return { store, service, id, dailyId, read, submit, review };
}

test('leave submission is scoped to the current pupil/year and replays without creating duplicate days', async () => {
  const f = fixture();
  const dates = leaveDateRange('2026-10-12', '2026-10-18');
  const first = await f.submit({ dates, reason: 'Điều trị bệnh' });
  assert.equal(first.created.length, 5);
  assert.equal(f.store.dump().filter(([path]) => path.includes(`/${LEAVE_REQUEST_COLLECTION}/`)).length, 5);
  const commits = f.store.commits;
  const repeated = await f.submit({ dates, reason: 'Một lần gửi lại do mạng chậm' });
  assert.equal(repeated.created.length, 0); assert.equal(repeated.existing.length, 5); assert.equal(f.store.commits, commits);
  assert.equal(f.read().reason, 'Điều trị bệnh');
  await assert.rejects(f.service.submitLeaveRequest({ ...actor, accessCode: 'HS999' }, { dates: [date], reason: 'Giả mạo' }), /đăng nhập đã thay đổi/);
  await assert.rejects(f.service.submitLeaveRequest(admin, { dates: [date], reason: 'Gửi thay' }), /Chỉ học sinh/);
  f.store.put(`${root}/settings/global`, { schoolYear: '2027-2028' });
  await assert.rejects(f.submit(), /năm học hiện tại/);
});

test('invalid reasons/dates and locked years create no requests', async () => {
  const f = fixture();
  for (const payload of [
    { dates: [date], reason: ' ' }, { dates: [date], reason: 'x'.repeat(1001) },
    { dates: ['2026-02-31'], reason: 'Lý do' }, { dates: ['2026-10-17'], reason: 'Cuối tuần' },
    { dates: ['2027-09-01'], reason: 'Khác năm' }, { dates: [date, date], reason: 'Lặp ngày' }
  ]) await assert.rejects(f.submit(payload));
  assert.equal(f.store.commits, 0);
  for (const settings of [{ inputYearLocks: { [student.schoolYear]: true } }, { maintenance: { active: true } }]) {
    f.store.put(`${root}/settings/global`, { schoolYear: student.schoolYear, ...settings });
    await assert.rejects(f.submit(), /khóa nhập liệu|bảo trì/);
  }
  assert.equal(f.store.commits, 0);
});

test('approval atomically changes KP to CP, preserves classmates and is idempotent', async () => {
  const f = fixture(); await f.submit();
  const other = { studentId: 'other', status: 'KP', updatedAt: 20 };
  f.store.put(`${root}/class_attendance/${f.dailyId}`, { schoolYear: student.schoolYear, schoolCode: 'NAN', className: '7A', date,
    records: { [student.id]: { studentId: student.id, status: 'KP', updatedAt: 10 }, other } });
  await f.review();
  const attendance = f.store.get(`${root}/class_attendance/${f.dailyId}`);
  assert.equal(f.read().status, 'approved');
  assert.equal(attendance.records[student.id].status, 'CP'); assert.equal(attendance.records[student.id].reportedStatus, 'KP');
  assert.equal(attendance.records[student.id].leaveRequestId, f.id); assert.deepEqual(attendance.records.other, other);
  const snapshot = f.store.dump();
  assert.equal((await f.review()).replayed, true); assert.deepEqual(f.store.dump(), snapshot);
  await assert.rejects(f.service.reviewLeaveRequest(actor, { requestId: f.id, decision: 'approved', expectedVersion: 1 }), /Chỉ admin/);
});

test('approval before attendance creates CP, while rejection never invents an absence', async () => {
  const f = fixture(); await f.submit(); await f.review();
  assert.equal(f.store.get(`${root}/class_attendance/${f.dailyId}`).records[student.id].status, 'CP');
  const rejected = fixture(); await rejected.submit(); await rejected.review('rejected');
  assert.equal(rejected.read().status, 'rejected');
  assert.equal(rejected.store.get(`${root}/class_attendance/${rejected.dailyId}`), undefined);
  await rejected.submit({ dates: [date], reason: 'Bổ sung lý do nghỉ chính xác' });
  assert.equal(rejected.read().version, 2);
  await assert.rejects(rejected.review('approved', 1), /gửi lại/);
  assert.equal(rejected.read().status, 'pending');
  await rejected.review('approved', 2);
  assert.equal(rejected.read().status, 'approved');
});

test('failed commit, duplicate daily sheets and moved pupils never acknowledge approval', async () => {
  const f = fixture(); await f.submit(); f.store.failCommit = true;
  await assert.rejects(f.review(), /commit failure/);
  assert.equal(f.read().status, 'pending'); assert.equal(f.store.get(`${root}/class_attendance/${f.dailyId}`), undefined);
  f.store.failCommit = false;
  const daily = { schoolYear: student.schoolYear, schoolCode: 'NAN', className: '7A', date, records: {} };
  f.store.put(`${root}/class_attendance/legacy-one`, daily); f.store.put(`${root}/class_attendance/legacy-two`, daily);
  await assert.rejects(f.review(), /nhiều bảng điểm danh/);
  assert.equal(f.read().status, 'pending');
  f.store.put(`${root}/students/${student.id}`, { ...student, className: '8A' });
  await assert.rejects(f.review(), /đổi lớp/);
  await f.review('rejected');
  assert.equal(f.read().status, 'rejected', 'admin can reject an outdated request without granting leave in the wrong class');
  await f.submit();
  assert.equal(f.read().className, '8A'); assert.equal(f.read().version, 2);
});

test('approval resolves a retained legacy daily ID and campuses use separate new daily IDs', async () => {
  const f = fixture(); await f.submit();
  f.store.put(`${root}/class_attendance/old-sheet-7PC`, { schoolYear: student.schoolYear, schoolCode: 'NAN', className: '7A', date, records: {} });
  await f.review();
  assert.equal(f.store.get(`${root}/class_attendance/old-sheet-7PC`).records[student.id].status, 'CP');
  assert.equal(f.store.get(`${root}/class_attendance/${f.dailyId}`), undefined);
  const otherCampus = { ...student, id: 'other-campus', accessCode: 'HS99999', schoolCode: 'TQK' };
  f.store.put(`${root}/students/${otherCampus.id}`, otherCampus);
  const result = await f.service.submitLeaveRequest({ ...actor, studentId: otherCampus.id, accessCode: otherCampus.accessCode, schoolCode: 'TQK' }, { dates: [date], reason: 'Xin nghỉ' });
  await f.service.reviewLeaveRequest(admin, { requestId: result.created[0].id, decision: 'approved', expectedVersion: 1 });
  const campusId = attendanceDocumentId([], { ...otherCampus, date });
  assert.notEqual(campusId, f.dailyId);
  assert.equal(f.store.get(`${root}/class_attendance/${campusId}`).records[otherCampus.id].status, 'CP');
});

test('ordinary monitor attendance remains editable; approved leave stays CP without erasing the report', async () => {
  const f = fixture();
  const leader = { ...student, id: 'monitor', accessCode: 'HS00001', isClassLeader: true };
  f.store.put(`${root}/students/${leader.id}`, leader);
  const monitor = { ...actor, studentId: leader.id, accessCode: leader.accessCode };
  const payload = { documentId: f.dailyId, student: { id: student.id }, status: 'KP', schoolYear: student.schoolYear, schoolCode: 'NAN', className: '7A', date };
  const reported = await f.service.saveAttendance(monitor, payload);
  assert.equal(reported.status, 'KP');
  await f.submit(); await f.review();
  const approved = f.store.get(`${root}/class_attendance/${f.dailyId}`).records[student.id];
  await assert.rejects(f.service.saveAttendance(monitor, { ...payload, expectedEntry: reported }), /vừa được người khác sửa/);
  const canonical = await f.service.saveAttendance(monitor, { ...payload, expectedEntry: approved });
  assert.equal(canonical.status, 'CP'); assert.equal(canonical.reportedStatus, 'KP'); assert.equal(canonical.leaveRequestId, f.id);
  await assert.rejects(f.service.saveAttendance(actor, { ...payload, expectedEntry: canonical }), /quyền điểm danh/);
  f.store.put(`${root}/settings/global`, { schoolYear: student.schoolYear, inputYearLocks: { [student.schoolYear]: true } });
  await assert.rejects(f.service.saveAttendance(monitor, { ...payload, expectedEntry: canonical }), /khóa nhập liệu/);
});

test('leave date selection stays within a bounded range and week selection crosses months correctly', () => {
  assert.deepEqual(leaveReviewDates('week', '2026-10-01'), ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']);
  assert.deepEqual(leaveDateRange('2026-10-16', '2026-10-19'), ['2026-10-16', '2026-10-19']);
  assert.throws(() => leaveDateRange('2026-10-17', '2026-10-18'), /không có ngày học/);
  assert.throws(() => leaveDateRange('2026-10-01', '2026-12-01'), /31 ngày/);
  assert.throws(() => leaveDateRange('2026-02-31'), /hợp lệ/);
});

test('admin can correct an approved absence to present, retain the leave history and later restore CP', async () => {
  const f = fixture(); await f.submit(); await f.review();
  const target = `${root}/class_attendance/${f.dailyId}`;
  const approved = f.store.get(target).records[student.id];
  const payload = { documentId: f.dailyId, student: { id: student.id }, status: '', expectedEntry: approved,
    schoolYear: student.schoolYear, schoolCode: 'NAN', className: '7A', date, overrideApprovedLeave: true };
  const present = await f.service.saveAttendance(admin, payload);
  assert.equal(present.status, ''); assert.equal(present.leaveAttendanceOverride, true);
  assert.equal(present.leaveOverrideBy, admin.uid); assert.equal(present.leaveRequestId, f.id);
  assert.equal(f.read().status, 'approved'); assert.equal(f.store.get(target).records[student.id].status, '');
  await f.review();
  assert.equal(f.store.get(target).records[student.id].status, '', 'replaying an old approval does not erase a newer attendance correction');
  await assert.rejects(f.service.saveAttendance(admin, { ...payload, status: 'KP' }), /vừa được người khác sửa/);
  const monitorProfile = { ...student, id: 'monitor', accessCode: 'HS00001', isClassLeader: true };
  f.store.put(`${root}/students/monitor`, monitorProfile);
  const monitor = { ...actor, studentId: 'monitor', accessCode: monitorProfile.accessCode };
  await assert.rejects(f.service.saveAttendance(monitor, { ...payload, expectedEntry: present }), /Chỉ admin/);
  const later = await f.service.saveAttendance(monitor, { ...payload, status: 'KP', expectedEntry: present, overrideApprovedLeave: false });
  assert.equal(later.status, ''); assert.equal(later.reportedStatus, 'KP'); assert.equal(later.leaveOverrideBy, admin.uid);
  const restored = await f.service.saveAttendance(admin, { ...payload, status: 'CP', expectedEntry: later });
  assert.equal(restored.status, 'CP'); assert.equal(restored.leaveAttendanceOverride, undefined);
  f.store.put(`${root}/settings/global`, { schoolYear: student.schoolYear, inputYearLocks: { [student.schoolYear]: true } });
  await assert.rejects(f.service.saveAttendance(admin, { ...payload, expectedEntry: restored }), /khóa nhập liệu/);
});
