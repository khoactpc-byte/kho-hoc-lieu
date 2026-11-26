import { REGISTRATION_WEB_APP_URL } from '../config/registration';
import { requestJsonp } from './jsonpClient';
let cached, cachedAt = 0, pending;
export function loadStudentEthnicities({ force = false } = {}) {
  if (pending) return pending;
  if (!force && cached && Date.now() - cachedAt < 60000) return Promise.resolve(cached);
  const request = requestJsonp(REGISTRATION_WEB_APP_URL, { action: 'ethnicities' }, { timeoutMs: 20000 }).then(data => {
    const items = [...new Set((Array.isArray(data?.items) ? data.items : []).filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))];
    if (data?.success === false || !items.length) throw new Error(data?.message || 'Chưa tải được danh sách dân tộc từ sheet dantoc.');
    cached = items; cachedAt = Date.now(); return items;
  }).finally(() => { if (pending === request) pending = null; });
  pending = request; return request;
}
