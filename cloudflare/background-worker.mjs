import { runBackground } from './backend/api.mjs';
export default {
  scheduled(_event, env, ctx) { ctx.waitUntil(runBackground(env)); },
  fetch() { return new Response('Not found', { status: 404 }); }
};
