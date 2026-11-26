import { createHash, randomBytes } from 'node:crypto';
import { rememberedDevices } from '../lib/rememberedDevices.mjs';

export const REMEMBER_LOGIN_MS = 30 * 24 * 3600000;
const hash = token => createHash('sha256').update(token).digest('hex');
const invalid = () => Object.assign(new Error('Phiên ghi nhớ đã hết hạn. Vui lòng đăng nhập lại.'), { status: 401 });
const validToken = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
async function callBridge(payload) {
  const { APPS_SCRIPT_URL: url, APPS_SCRIPT_CLIENT_TOKEN: clientToken, IDENTITY_BRIDGE_TOKEN: identityBridgeToken } = process.env;
  if (!url || !clientToken || !identityBridgeToken) throw new Error('Missing bridge');
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, clientToken, identityBridgeToken }), signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('Bridge unavailable');
  const result = await response.json();
  if (result.errorCode === 'AUTH_INVALID') throw invalid();
  if (result.status !== 'success') throw new Error('Bridge unavailable');
  return result;
}
const publicSession = result => ({ role: result.role,
  ...(result.adminSessionToken ? { adminSessionToken: result.adminSessionToken } : {}),
  ...(result.staffSessionToken ? { staffSessionToken: result.staffSessionToken } : {}),
  ...(result.studentSessionToken ? { studentSessionToken: result.studentSessionToken } : {}),
  ...(result.teacherProfile ? { teacherProfile: result.teacherProfile } : {}),
  ...(result.studentProfile ? { studentProfile: result.studentProfile } : {}) });

export function createRememberLoginHandler({ context = rememberedDevices, bridge = callBridge, now = Date.now, makeToken = () => randomBytes(32).toString('hex') } = {}) {
  return async event => {
    const respond = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, body: JSON.stringify(body) });
    if (event.httpMethod !== 'POST') return respond(405, { error: 'Chỉ nhận POST.' });
    try {
      if (event.isBase64Encoded || Buffer.byteLength(event.body || '') > 12000) return respond(413, { error: 'Yêu cầu quá lớn.' });
      let payload; try { payload = JSON.parse(event.body || '{}'); } catch { return respond(400, { error: 'Yêu cầu không hợp lệ.' }); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !['create', 'restore', 'forget'].includes(payload.action)) return respond(400, { error: 'Thao tác không hợp lệ.' });
      if (payload.action === 'forget') {
        if (!validToken(payload.rememberToken)) throw invalid();
        await context(event).revoke(hash(payload.rememberToken));
        return respond(200, { forgotten: true });
      }
      if (payload.action === 'restore' && payload.rememberToken) {
        if (!validToken(payload.rememberToken)) throw invalid();
        const store = context(event), key = hash(payload.rememberToken), saved = await store.read(key);
        if (!saved?.active || saved.expiresAt <= now()) throw invalid();
        const result = await bridge({ action: 'resumeBrowserSession', rememberIdentity: saved.identity });
        // A concurrent logout must win over a restore which was already in flight.
        const current = await store.read(key);
        if (!current?.active || current.expiresAt <= now()) throw invalid();
        return respond(200, publicSession(result));
      }
      const tokens = Object.fromEntries(['adminSessionToken', 'staffSessionToken', 'studentSessionToken'].map(key => [key, typeof payload[key] === 'string' ? payload[key] : '']));
      if (!Object.values(tokens).some(Boolean)) throw invalid();
      const result = await bridge({ action: 'describeBrowserSession', ...tokens });
      if (payload.action === 'restore') return respond(200, publicSession(result));
      if (!['admin', 'thd', 'teacher', 'student'].includes(result.rememberIdentity?.role) || result.rememberIdentity.role !== result.role) throw invalid();
      const rememberToken = makeToken(), expiresAt = now() + REMEMBER_LOGIN_MS;
      await context(event).write(hash(rememberToken), { identity: result.rememberIdentity, expiresAt, createdAt: now(), active: true });
      return respond(200, { rememberToken, expiresAt });
    } catch (error) {
      return respond(error.status === 401 ? 401 : 503, { error: error.status === 401 ? error.message : 'Chưa kết nối được máy chủ ghi nhớ đăng nhập. Vui lòng thử lại.',
        errorCode: error.status === 401 ? 'AUTH_INVALID' : /^[A-Za-z0-9_]{1,60}$/.test(error.name || '') ? error.name : 'DEVICE_STORAGE_UNAVAILABLE' });
    }
  };
}
const handle = createRememberLoginHandler();
// Functions v2 supplies the complete Blobs context, including the uncached
// endpoint needed for immediate revocation. The Lambda adapter stays testable.
export default async function rememberLogin(request) {
  const result = await handle({ httpMethod: request.method, body: await request.text() });
  return new Response(result.body, { status: result.statusCode, headers: result.headers });
}
