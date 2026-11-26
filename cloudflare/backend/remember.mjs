import { callGoogleBridge, serverError } from './bridge.mjs';
const lifetime = 30 * 24 * 3600000;
const hash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('');
const valid = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const publicSession = data => Object.fromEntries(['role', 'adminSessionToken', 'staffSessionToken', 'studentSessionToken', 'teacherProfile', 'studentProfile'].filter(key => data[key] !== undefined).map(key => [key, data[key]]));
export async function rememberLogin(payload, env, { now = Date.now, bridge = (action, data) => callGoogleBridge(env, action, data) } = {}) {
  if (!['create', 'restore', 'forget'].includes(payload.action)) throw serverError(400, 'Thao tác không hợp lệ.');
  const db = env.PROFILE_INTAKE;
  if (!db) throw serverError(503, 'Chưa cấu hình bộ nhớ đăng nhập Cloudflare.');
  const read = async key => db.prepare('SELECT identity_json,expires_at FROM remembered_logins WHERE token_hash=? AND revoked_at IS NULL').bind(key).first();
  if (payload.action === 'forget') {
    if (!valid(payload.rememberToken)) throw serverError(401, 'Phiên ghi nhớ không hợp lệ.');
    await db.prepare('UPDATE remembered_logins SET revoked_at=? WHERE token_hash=?').bind(now(), await hash(payload.rememberToken)).run();
    return { forgotten: true };
  }
  if (payload.action === 'restore' && payload.rememberToken) {
    if (!valid(payload.rememberToken)) throw serverError(401, 'Phiên ghi nhớ đã hết hạn. Hãy đăng nhập lại.');
    const key = await hash(payload.rememberToken), saved = await read(key);
    if (!saved || saved.expires_at <= now()) throw serverError(401, 'Phiên ghi nhớ đã hết hạn. Hãy đăng nhập lại một lần để chuyển sang Cloudflare.');
    const result = await bridge('resumeBrowserSession', { rememberIdentity: JSON.parse(saved.identity_json) });
    const current = await read(key);
    if (!current || current.expires_at <= now()) throw serverError(401, 'Phiên ghi nhớ đã bị thu hồi.');
    return publicSession(result);
  }
  const tokens = Object.fromEntries(['adminSessionToken', 'staffSessionToken', 'studentSessionToken'].map(key => [key, typeof payload[key] === 'string' && payload[key].length <= 4096 ? payload[key] : '']));
  if (!Object.values(tokens).some(Boolean)) throw serverError(401, 'Cần đăng nhập lại.');
  const result = await bridge('describeBrowserSession', tokens);
  if (payload.action === 'restore') return publicSession(result);
  if (!['admin', 'teacher', 'thd', 'student'].includes(result.role) || result.rememberIdentity?.role !== result.role) throw serverError(401, 'Phiên ghi nhớ không hợp lệ.');
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const stamp = now(), expiresAt = stamp + lifetime;
  await db.prepare('INSERT INTO remembered_logins(token_hash,identity_json,created_at,expires_at) VALUES (?,?,?,?)').bind(await hash(token), JSON.stringify(result.rememberIdentity), stamp, expiresAt).run();
  return { rememberToken: token, expiresAt };
}
