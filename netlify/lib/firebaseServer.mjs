import { getAuth } from 'firebase-admin/auth';
import { firebaseStore } from './firebaseStore.mjs';

export function firebaseServer() {
  const { app, store, appId } = firebaseStore();
  return { store, auth: getAuth(app), appId };
}

export async function verifyStaffSession(payload) {
  const { APPS_SCRIPT_URL: url, APPS_SCRIPT_CLIENT_TOKEN: clientToken, IDENTITY_BRIDGE_TOKEN: identityBridgeToken } = process.env;
  if (!url || !clientToken || !identityBridgeToken) throw Object.assign(new Error('Chưa cấu hình máy chủ xác thực.'), { status: 503 });
  let response, result;
  try {
    response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'getSessionIdentity', clientToken, identityBridgeToken,
        adminSessionToken: payload.adminSessionToken || '', staffSessionToken: payload.staffSessionToken || '' }),
      signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw Object.assign(new Error('Máy chủ xác thực chưa phản hồi.'), { status: response.status === 429 ? 429 : 502 });
    result = await response.json();
  } catch (error) {
    if (error?.status) throw error;
    throw Object.assign(new Error('Máy chủ xác thực tạm gián đoạn. Giữ nội dung để thử lại.'), { status: 502, cause: error });
  }
  if (result?.status !== 'success' || !result.identity) throw Object.assign(new Error('Phiên nhân viên đã hết hiệu lực.'), { status: 401 });
  return result.identity;
}

export async function verifyStudentSession(payload) {
  const { APPS_SCRIPT_URL: url, APPS_SCRIPT_CLIENT_TOKEN: clientToken, IDENTITY_BRIDGE_TOKEN: identityBridgeToken } = process.env;
  if (!url || !clientToken || !identityBridgeToken) throw Object.assign(new Error('Chưa cấu hình máy chủ xác thực.'), { status: 503 });
  if (!payload.studentSessionToken) throw Object.assign(new Error('Cần đăng nhập lại.'), { status: 401 });
  let response, result;
  try {
    response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'validateStudentSession', clientToken, identityBridgeToken, studentSessionToken: payload.studentSessionToken }),
      signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw Object.assign(new Error('Máy chủ xác thực chưa phản hồi.'), { status: response.status === 429 ? 429 : 502 });
    result = await response.json();
  } catch (error) {
    if (error?.status) throw error;
    throw Object.assign(new Error('Máy chủ xác thực tạm gián đoạn. Giữ nội dung để thử lại.'), { status: 502, cause: error });
  }
  if (result?.status !== 'success' || !result.student) throw Object.assign(new Error('Phiên học sinh đã hết hiệu lực.'), { status: 401 });
  return result.student;
}
