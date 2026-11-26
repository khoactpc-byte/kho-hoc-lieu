import { createHash } from 'node:crypto';
import { serverContext } from './context.mjs';
import { callGoogleBridge, serverError } from './bridge.mjs';
import { issueSessionLease } from '../../netlify/lib/sessionLease.mjs';
import { eligibleStudentProfiles, selectStudentIdentity } from '../../src/utils/studentIdentitySelection.js';
import { extractSchoolYearFromText } from '../../src/utils/schoolYearText.js';
const hash = value => createHash('sha256').update(value).digest('hex');
export async function exchangeIdentity(payload, env, ip = 'unknown', { context = serverContext(env), bridge = (action, data) => callGoogleBridge(env, action, data) } = {}) {
  const { store, auth, appId } = context, root = `artifacts/${appId}/public/data`;
  let claims, uid, student, studentSessionToken, leaseToken, originalExpiresAt;
  if (['student', 'student-session'].includes(payload.kind)) {
    const code = String(payload.accessCode || '').trim().toUpperCase();
    if (!/^HS\d{3,15}$/.test(code)) throw serverError(401, 'Mã học sinh không hợp lệ.');
    const rateRef = store.doc(`identity_attempts/${hash(`${ip}:student`)}`);
    await store.runTransaction(async tx => {
      const previous = (await tx.get(rateRef)).data() || {}, stamp = Date.now(), count = previous.until > stamp ? Number(previous.count || 0) : 0;
      if (count >= 240) throw serverError(429, 'Thử đăng nhập quá nhiều lần. Hãy thử lại sau 15 phút.');
      tx.set(rateRef, { count: count + 1, until: previous.until > stamp ? previous.until : stamp + 900000 });
    });
    const result = await store.collection(`${root}/students`).where('accessCode', '==', code).limit(16).get();
    if (result.size > 15) throw serverError(409, 'Có quá nhiều hồ sơ cùng mã; cần đối soát.');
    let records = result.docs.map(item => ({ ...item.data(), id: item.id })).filter(item => item.status !== 'dropped');
    if (!records.length) throw serverError(401, 'Không tìm thấy học sinh đang học.');
    const settings = (await store.doc(`${root}/settings/global`).get()).data() || {};
    student = selectStudentIdentity(records, settings.schoolYear);
    const stableKey = student.studentKey || student.accessCode;
    const siblings = await store.collection(`${root}/students`).where('studentKey', '==', stableKey).limit(16).get();
    const aliases = /^HS\d+$/.test(stableKey) ? await store.collection(`${root}/students`).where('accessCode', '==', stableKey).limit(16).get() : { docs: [] };
    if (siblings.docs.length > 15 || aliases.docs.length > 15) throw serverError(409, 'Định danh có quá nhiều hồ sơ.');
    records = [...new Map([...records, ...siblings.docs.map(item => ({ ...item.data(), id: item.id })), ...aliases.docs.map(item => ({ ...item.data(), id: item.id }))].map(item => [item.id, item])).values()];
    uid = `student_${hash(`${appId}:${stableKey}`).slice(0, 40)}`;
    let session;
    if (payload.kind === 'student-session') {
      const verified = await bridge('validateStudentSession', { studentSessionToken: payload.studentSessionToken });
      if (verified.student?.accessCode !== code || extractSchoolYearFromText(verified.student.schoolYear, '') !== extractSchoolYearFromText(student.schoolYear, '') || verified.student.schoolCode !== student.schoolCode || verified.student.className !== student.className) throw serverError(401, 'Hồ sơ hoặc phiên học sinh đã thay đổi.');
      session = { studentSessionToken: payload.studentSessionToken, studentProfile: verified.student, expiresAt: verified.student.expiresAt };
    } else session = await bridge('createVerifiedStudentSession', { password: payload.password, student: { id: student.id, accessCode: code, fullName: student.fullName || '', className: student.className || '', schoolYear: student.schoolYear || '', schoolCode: student.schoolCode || '' } });
    if (!Number.isSafeInteger(session.studentProfile?.accountVersion) || session.studentProfile.accountVersion < 0) throw serverError(401, 'Chưa xác nhận được mật khẩu học sinh.');
    claims = { role: 'student', appId, studentId: student.id, accessCode: code, studentKey: stableKey, schoolYear: extractSchoolYearFromText(student.schoolYear, ''),
      studentIds: eligibleStudentProfiles(records, settings.schoolYear).map(item => item.id), grade: String(student.className || '').match(/^[1-9]\d*/)?.[0] || String(student.grade || ''),
      schoolCode: student.schoolCode || 'UNKNOWN', className: student.className || '', sessionVersion: session.studentProfile.accountVersion };
    studentSessionToken = session.studentSessionToken; leaseToken = studentSessionToken; originalExpiresAt = Number(session.expiresAt);
  } else if (payload.kind === 'staff') {
    const identity = (await bridge('getSessionIdentity', { adminSessionToken: payload.adminSessionToken || '', staffSessionToken: payload.staffSessionToken || '' })).identity;
    if (!['admin', 'teacher', 'thd'].includes(identity?.role)) throw serverError(401, 'Vai trò không hợp lệ.');
    leaseToken = payload.adminSessionToken || payload.staffSessionToken; originalExpiresAt = Number(identity.expiresAt);
    claims = identity.role === 'teacher' ? { role: 'teacher', appId, teacherId: identity.teacherId, schoolCode: identity.schoolCode, grades: identity.grades, subjects: identity.subjects, sessionVersion: identity.sessionVersion } : { role: identity.role, appId };
    uid = identity.role === 'teacher' ? `teacher_${hash(`${appId}:${identity.teacherId}`).slice(0, 40)}` : `staff_${hash(`${appId}:${identity.role}`).slice(0, 40)}`;
  } else throw serverError(400, 'Loại đăng nhập không hợp lệ.');
  const lease = await issueSessionLease({ store, appId, uid, token: leaseToken, expiresAt: originalExpiresAt, identity: claims });
  return { firebaseToken: await auth.createCustomToken(uid, { ...claims, sessionId: lease.sessionId }), ...lease, ...(student ? { student, studentSessionToken, studentPasswordVerified: true } : {}) };
}
