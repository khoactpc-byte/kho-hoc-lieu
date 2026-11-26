import { serverContext } from './context.mjs';
import { callGoogleBridge, verifyWorkerIdentity, serverError } from './bridge.mjs';
import { rememberLogin } from './remember.mjs';
import { exchangeIdentity } from './identity.mjs';
import { createQuizHandler } from '../../netlify/functions/quiz.mjs';
import { createDataHandler } from '../../netlify/functions/data.mjs';
import { createSystemHandler } from '../../netlify/functions/system.mjs';
import { createSessionHandler } from '../../netlify/functions/session.mjs';
import { createEssayWorkHandler } from '../../netlify/functions/essay-work.mjs';
import { createEssayFileHandler } from '../../netlify/functions/essay-file.mjs';
import { createLessonSyncHandler } from '../../netlify/functions/lesson-sync.mjs';
import { createLessonMigrationHandler } from '../../netlify/functions/lesson-migration.mjs';
import { createLessonDeliveryService } from '../../netlify/lib/lessonDelivery.mjs';
import { createEssayWorkService } from '../../netlify/lib/essayWork.mjs';
import { verifyApiActor } from '../../netlify/lib/apiActor.mjs';

export async function handleBackend(request, env, endpoint, body, { fetchImpl = fetch } = {}) {
  const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  try {
    let payload;
    try { payload = JSON.parse(new TextDecoder().decode(body)); } catch { throw serverError(400, 'JSON không hợp lệ.'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw serverError(400, 'Yêu cầu không hợp lệ.');
    const bridge = (action, data) => callGoogleBridge(env, action, data, { fetchImpl, timeoutMs: action === 'gradeEssaySubmission' ? 240000 : 25000 });
    if (endpoint === 'remember-login') return reply(200, await rememberLogin(payload, env, { bridge }));
    if (endpoint === 'identity') return reply(200, await exchangeIdentity(payload, env, request.headers.get('cf-connecting-ip') || 'unknown', { bridge }));
    const context = () => serverContext(env);
    const verifyStaff = data => verifyWorkerIdentity(data, 'staff', { env, fetchImpl });
    const verifyStudent = data => verifyWorkerIdentity(data, 'student', { env, fetchImpl });
    const verifyActor = (ctx, event, data) => verifyApiActor(ctx, event, data, { verifyStaff });
    const handlers = {
      quiz: () => createQuizHandler({ enabled: () => env.KHL_SERVER_QUIZ_ENABLED === 'true', context, verifyStaff }),
      session: () => createSessionHandler({ context, verifyStaff, verifyStudent }),
      data: () => createDataHandler({ context, verifyActor, verifyFile: async (actor, submission) => (await bridge('verifyStudentUpload', { studentId: actor.studentId, accessCode: actor.accessCode, fileId: submission.fileId, uploadReceipt: submission.uploadReceipt })).file }),
      system: () => createSystemHandler({ context, verifyActor, fenceReady: () => env.KHL_MAINTENANCE_RULES_READY === 'true', mailbox: data => bridge('restoreMailboxFromBackup', data) }),
      'essay-work': () => createEssayWorkHandler({ context, verifyStaff, bridge, dispatch: async () => { if (env.CLOUDFLARE_BACKGROUND_ENABLED !== 'true') throw serverError(503, 'Bộ xử lý nền Cloudflare chưa được bật.'); } }),
      'essay-file': () => createEssayFileHandler({ context, verifyStaff, bridge }),
      'lesson-sync': () => createLessonSyncHandler({ context, verifyStaff, service: ctx => createLessonDeliveryService({ ...ctx, env, fetchImpl }) }),
      'lesson-migration': () => createLessonMigrationHandler({ context, verifyActor, env, fetchImpl })
    };
    if (!Object.hasOwn(handlers, endpoint)) return reply(404, { error: 'Không tìm thấy.' });
    const event = { httpMethod: request.method, body: JSON.stringify(payload), headers: Object.fromEntries(request.headers), isBase64Encoded: false };
    const result = await handlers[endpoint]()(event);
    return new Response(result.body, { status: result.statusCode, headers: result.headers });
  } catch (error) {
    return reply(error.status || 503, { error: error.status ? error.message : 'Cloudflare chưa xử lý được yêu cầu. Giữ bản nháp để thử lại.', ...(error.status === 401 ? { errorCode: 'AUTH_INVALID' } : {}) });
  }
}

export async function runBackground(env) {
  if (env.CLOUDFLARE_BACKGROUND_ENABLED !== 'true') return;
  const context = serverContext(env), bridge = (action, data) => callGoogleBridge(env, action, data, { timeoutMs: 240000 });
  const essays = createEssayWorkService({ ...context, bridge });
  if (env.CLOUDFLARE_BACKGROUND_ENABLED === 'true') {
    const ids = await essays.pendingIds();
    await Promise.all(ids.map(id => essays.grade(id).catch(error => console.error('Cloudflare essay job:', error.status || error.code || error.name))));
    await essays.recoverUnqueued();
  }
  if (env.KHL_LESSON_SYNC_ENABLED === 'true') await createLessonDeliveryService({ ...context, env }).drain();
}
