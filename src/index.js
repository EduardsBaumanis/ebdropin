import { createApp } from './app.js';
import { makeDeps } from './deps.js';

export { WorkshopLock } from './lock-do.js';

export default {
  async fetch(request, env, ctx) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    return createApp(makeDeps(env, ctx, request)).fetch(request);
  },
};
