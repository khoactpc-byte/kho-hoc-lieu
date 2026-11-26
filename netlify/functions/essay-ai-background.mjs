import { firebaseStore } from '../lib/firebaseStore.mjs';
import { createEssayWorkService, essayWorkerAuthorized, ESSAY_AI_PARALLEL_LIMIT } from '../lib/essayWork.mjs';
export function createEssayBackgroundHandler({createService=()=>createEssayWorkService(firebaseStore()),now=Date.now,workerToken=()=>process.env.IDENTITY_BRIDGE_TOKEN}={}) { return async event => {
  if (event.httpMethod !== 'POST' || !essayWorkerAuthorized(event.headers?.['x-essay-worker'] || event.headers?.['X-Essay-Worker'], workerToken())) return { statusCode: 403, body: '' };
  let payload; try { payload = JSON.parse(event.body || '{}'); } catch { return { statusCode: 400, body: '' }; }
  if (!Array.isArray(payload.ids) || !payload.ids.length && payload.recover!==true || payload.ids.length > ESSAY_AI_PARALLEL_LIMIT) return { statusCode: 400, body: '' };
  const service = createService();
  const stopAt = now() + 10 * 60 * 1000;
  await Promise.all(payload.ids.map(async id => {
    try { await service.grade(id); } catch (error) { console.error('Essay job not processed:', error.status || error.name); }
  }));
  if(payload.recover===true)try{await service.recoverUnqueued();}catch(error){console.warn('Essay registration recovery deferred:',error.status || error.name);}
  for (let batch = 0; batch < 5; batch++) {
    const ids = await service.pendingIds();
    if (!ids.length) break;
    let processed = false;
    await Promise.all(ids.map(async id => {
      if (now() >= stopAt) return;
      try { const result = await service.grade(id); processed ||= result.status !== 'skipped'; } catch (error) { console.error('Essay queue waiting:', error.status || error.name); }
    }));
    if (!processed) break;
  }
  return { statusCode: 200, body: '' };
}; }
export const handler=createEssayBackgroundHandler();
