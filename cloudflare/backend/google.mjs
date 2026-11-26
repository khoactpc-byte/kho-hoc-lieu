import { createSign, createVerify } from 'node:crypto';
import { serverError } from './bridge.mjs';
const base64url = value => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
const audience = 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';
export function createGoogleClient(env, { fetchImpl = fetch, now = Date.now } = {}) {
  let account, access, certificates;
  const credentials = () => {
    if (!account) {
      try { account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON || '{}'); } catch { throw serverError(503, 'Cấu hình Firebase trên Cloudflare chưa hợp lệ.'); }
      if (!/^[a-z][a-z0-9-]{4,62}$/.test(account.project_id || '') || !account.client_email || !account.private_key) throw serverError(503, 'Chưa cấu hình máy chủ Firebase trên Cloudflare.');
    }
    return account;
  };
  const sign = claims => {
    const data = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url(claims)}`;
    return `${data}.${createSign('RSA-SHA256').update(data).sign(credentials().private_key).toString('base64url')}`;
  };
  async function accessToken() {
    if (access?.until > now() + 60000) return access.token;
    const source = credentials(), stamp = Math.floor(now() / 1000);
    const assertion = sign({ iss: source.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: stamp, exp: stamp + 3600 });
    const response = await fetchImpl('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }), signal: AbortSignal.timeout(20000) });
    const result = await response.json();
    if (!response.ok || typeof result.access_token !== 'string' || !(result.expires_in > 60)) throw serverError(503, 'Chưa xác thực được kết nối Google Cloud.');
    access = { token: result.access_token, until: now() + Math.min(result.expires_in, 3600) * 1000 };
    return access.token;
  }
  async function request(url, options = {}) {
    const response = await fetchImpl(url, { ...options, headers: { 'Content-Type': 'application/json', ...options.headers, Authorization: `Bearer ${await accessToken()}` }, signal: options.signal || AbortSignal.timeout(25000) });
    const result = await response.json();
    const upstreamError = Array.isArray(result) ? result.find(item => item?.error)?.error : result?.error;
    if (!response.ok || upstreamError) {
      const code = upstreamError?.status || 'UNKNOWN';
      const codes = { ABORTED: 10, RESOURCE_EXHAUSTED: 8, NOT_FOUND: 5, ALREADY_EXISTS: 6, PERMISSION_DENIED: 7 };
      throw Object.assign(serverError(response.ok ? 503 : response.status, code === 'RESOURCE_EXHAUSTED' ? 'Google Cloud đã chạm hạn mức.' : 'Chưa xử lý được dữ liệu Google Cloud.'), { code: codes[code] || code });
    }
    return result;
  }
  const auth = {
    async createCustomToken(uid, claims = {}) {
      if (typeof uid !== 'string' || !uid || uid.length > 128) throw serverError(400, 'Định danh không hợp lệ.');
      const stamp = Math.floor(now() / 1000), source = credentials();
      return sign({ iss: source.client_email, sub: source.client_email, aud: audience, iat: stamp, exp: stamp + 3600, uid, claims });
    },
    async verifyIdToken(token, checkRevoked = true) {
      try {
        if (typeof token !== 'string' || token.length > 16000) throw new Error('invalid');
        const parts = token.split('.'); if (parts.length !== 3) throw new Error('invalid');
        const header = JSON.parse(Buffer.from(parts[0], 'base64url')), claims = JSON.parse(Buffer.from(parts[1], 'base64url'));
        const project = credentials().project_id, stamp = Math.floor(now() / 1000);
        if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid || claims.aud !== project || claims.iss !== `https://securetoken.google.com/${project}`
          || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128 || !Number.isFinite(claims.exp) || claims.exp <= stamp || !Number.isFinite(claims.iat) || claims.iat > stamp + 60 || !Number.isFinite(claims.auth_time) || claims.auth_time > stamp + 60) throw new Error('invalid');
        if (!certificates || certificates.until <= now() || !Object.hasOwn(certificates.keys, header.kid)) {
          const response = await fetchImpl('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com', { signal: AbortSignal.timeout(20000) });
          if (!response.ok) throw new Error('certificates');
          const keys = await response.json();
          certificates = { keys, until: now() + Math.min(Number(response.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1]) || 300, 3600) * 1000 };
        }
        const certificate = certificates.keys[header.kid];
        if (typeof certificate !== 'string' || !createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`).verify(certificate, Buffer.from(parts[2], 'base64url'))) throw new Error('signature');
        if (checkRevoked) {
          const data = await request(`https://identitytoolkit.googleapis.com/v1/projects/${project}/accounts:lookup`, { method: 'POST', body: JSON.stringify({ localId: [claims.sub] }) });
          const user = data.users?.find(item => item.localId === claims.sub);
          if (!user || user.disabled || Number(user.validSince || 0) > claims.auth_time) throw new Error('revoked');
        }
        return { ...claims, uid: claims.sub };
      } catch { throw serverError(401, 'Phiên Firebase đã hết hiệu lực. Hãy đăng nhập lại.'); }
    }
  };
  return { credentials, request, auth };
}
