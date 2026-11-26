// Cloudflare runtime. Legacy URL paths remain compatible without contacting Netlify.
import { handleProfileIntake } from './profile-intake.mjs';
import { handleCoreData } from './core-api.mjs';
import { handleBackend } from './backend/api.mjs';
const LIMITS = Object.freeze({ identity: 12000, session: 12000, 'remember-login': 12000, quiz: 800000, data: 800000,
  system: 800000, 'lesson-sync': 1800000, 'essay-work': 12000, 'essay-file': 12000 });
const json = (status, data, headers = {}) => new Response(JSON.stringify(data), { status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', ...headers } });

async function readBody(request, max) {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max)) throw Object.assign(new Error('body_limit'), { status: 413 });
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader(), chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw Object.assign(new Error('body_limit'), { status: 413 }); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(size); let offset = 0;
  for (const part of chunks) { body.set(part, offset); offset += part.byteLength; }
  return body;
}

export function createGateway(fetchImpl = fetch, timeoutMs = 55000) {
  return { async fetch(request, env) {
    const url = new URL(request.url);
    if(url.pathname==='/.site/core-data')return handleCoreData(request,env,{fetchImpl});
    if(url.pathname==='/.site/profile-intake')return handleProfileIntake(request,env,{fetchImpl});
    if (url.pathname === '/.site/health' && request.method === 'GET') return json(200, {
      status: 'web-ready', frontend: 'cloudflare-pages', backend: 'cloudflare-workers',
      dataMode: 'cloudflare-core-profiles-attendance-leave', profileIntake:env.PROFILE_INTAKE?'cloudflare-d1':'unconfigured',
      authentication:env.APPS_SCRIPT_URL && env.APPS_SCRIPT_CLIENT_TOKEN && env.IDENTITY_BRIDGE_TOKEN?'google-direct':'unconfigured',
      background:env.CLOUDFLARE_BACKGROUND_ENABLED === 'true'?'cloudflare-cron':'disabled', build: '2026-10-30-without-netlify' });
    if (!url.pathname.startsWith('/.netlify/')) {
      if (url.pathname.startsWith('/.site/') || url.pathname === '/_worker.js') return json(404, { error: 'Không tìm thấy.' });
      return env.ASSETS.fetch(request);
    }
    const match = url.pathname.match(/^\/\.netlify\/functions\/([a-z-]+)$/);
    const endpoint = match?.[1];
    if (!Object.hasOwn(LIMITS, endpoint || '') || url.search) return json(404, { error: 'Không tìm thấy.' });
    if (request.method !== 'POST') return json(405, { error: 'Chỉ nhận POST.' }, { Allow: 'POST' });
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return json(403, { error: 'Yêu cầu không cùng địa chỉ web.' });
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return json(415, { error: 'Chỉ nhận dữ liệu JSON.' });
    let body;
    try { body = await readBody(request, LIMITS[endpoint]); }
    catch (error) { return json(error.status || 400, { error: error.status === 413 ? 'Yêu cầu quá lớn.' : 'Chưa đọc được yêu cầu.' }); }
    return handleBackend(request, env, endpoint, body, { fetchImpl, timeoutMs });
  } };
}
export default createGateway();
