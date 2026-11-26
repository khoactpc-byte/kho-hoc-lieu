// Server-only Google bridge. Never forward arbitrary client actions or URLs.
import { normalizeSchoolCode, DEFAULT_SCHOOL_CODE } from '../../src/utils/schoolClasses.js';
export function serverError(status, message) { return Object.assign(new Error(message), { status }); }
export async function callGoogleBridge(env, action, payload = {}, { fetchImpl = fetch, timeoutMs = 25000 } = {}) {
  const url = env.APPS_SCRIPT_URL;
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url || '') || !env.APPS_SCRIPT_CLIENT_TOKEN || !env.IDENTITY_BRIDGE_TOKEN) {
    throw serverError(503, 'Chưa cấu hình xác thực Google trên Cloudflare.');
  }
  let response, data;
  try {
    response = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, action, clientToken: env.APPS_SCRIPT_CLIENT_TOKEN, identityBridgeToken: env.IDENTITY_BRIDGE_TOKEN }), signal: AbortSignal.timeout(timeoutMs) });
    data = await response.json();
  } catch { throw serverError(502, 'Chưa kết nối được máy chủ Google. Giữ nội dung để thử lại.'); }
  if (!response.ok || data?.status !== 'success') {
    const authAction = ['validateStudentSession', 'getSessionIdentity', 'describeBrowserSession', 'resumeBrowserSession', 'createVerifiedStudentSession'].includes(action);
    const message = String(data?.message || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd');
    if (data?.errorCode === 'AUTH_INVALID' || authAction && /phien|dang nhap|mat khau|tai khoan/i.test(message)) throw serverError(401, 'Phiên đăng nhập đã hết hạn hoặc thông tin tài khoản không hợp lệ. Hãy đăng nhập lại.');
    throw serverError(response.status === 429 ? 429 : 502, 'Máy chủ Google chưa xử lý được yêu cầu. Giữ nội dung để thử lại.');
  }
  return data;
}

const inFlightIdentities = new Map();

export async function verifyWorkerIdentity(payload, kind, { env, fetchImpl = fetch, now = Date.now } = {}) {
  const student = kind === 'student';
  const tokens = student ? { studentSessionToken: payload.studentSessionToken || '' }
    : { adminSessionToken: payload.adminSessionToken || '', staffSessionToken: payload.staffSessionToken || '' };
  if (!Object.values(tokens).some(value => typeof value === 'string' && value.length > 0 && value.length <= 4096)) throw serverError(401, 'Cần đăng nhập lại.');
  if (Object.values(tokens).some(value => typeof value !== 'string' || value.length > 4096)) throw serverError(400, 'Phiên đăng nhập không hợp lệ.');
  const flightKey = fetchImpl === fetch && env?.APPS_SCRIPT_URL
    ? `${env.APPS_SCRIPT_URL}|${student ? 'student' : 'staff'}|${tokens.studentSessionToken || ''}|${tokens.adminSessionToken || ''}|${tokens.staffSessionToken || ''}`
    : '';
  let pending = flightKey ? inFlightIdentities.get(flightKey) : null;
  if (!pending) {
    pending = callGoogleBridge(env, student ? 'validateStudentSession' : 'getSessionIdentity', tokens, { fetchImpl });
    if (flightKey) {
      inFlightIdentities.set(flightKey, pending);
      pending.finally(() => { if (inFlightIdentities.get(flightKey) === pending) inFlightIdentities.delete(flightKey); }).catch(() => {});
    }
  }
  const result = await pending;
  const actor = student ? result.student : result.identity;
  if (!actor || !Number.isSafeInteger(actor.expiresAt) || actor.expiresAt <= now()) throw serverError(401, 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.');
  if (student) {
    const schoolCode = normalizeSchoolCode(actor.schoolCode) || (!actor.schoolCode ? DEFAULT_SCHOOL_CODE : '');
    if (!/^HS\d{3,15}$/.test(actor.accessCode || '') || !['NAN', 'TQK'].includes(schoolCode)
      || !/^20\d{2}-20\d{2}$/.test(actor.schoolYear || '') || !/^[1-9]/.test(actor.className || '')) throw serverError(401, 'Phiên học sinh chưa đủ phạm vi hồ sơ.');
    return { ...actor, role: 'student', schoolCode, studentName: actor.fullName || actor.studentName || '' };
  }
  if (!['admin', 'teacher', 'thd'].includes(actor.role) || kind === 'admin' && actor.role !== 'admin') throw serverError(403, 'Không có quyền quản trị.');
  if (actor.role === 'teacher' && (!actor.teacherId || !['NAN', 'TQK'].includes(actor.schoolCode) || !Array.isArray(actor.grades) || !Array.isArray(actor.subjects))) throw serverError(403, 'Chưa có phân công giáo viên hợp lệ.');
  return actor.role === 'teacher' ? { ...actor, grades: actor.grades.map(String), subjects: actor.subjects.map(String) } : actor;
}
