import type { Env } from './env.js';
import { runScheduled } from './jobs.js';
import { createRouter } from './router.js';
import { aiRoutes } from './routes/ai.js';
import { dataRoutes } from './routes/data.js';
import { passportRoutes } from './routes/passport.js';
import { platformRoutes } from './routes/platform.js';
import { stickerRoutes } from './routes/sticker.js';

/**
 * The public app's server, on Cloudflare Workers. Static files are served
 * without running this; only /api reaches it (see wrangler.jsonc).
 */
const handle = createRouter([...platformRoutes, ...dataRoutes, ...aiRoutes, ...passportRoutes, ...stickerRoutes]);

export default {
  fetch: (request, env, exec) => handle(request, env, exec),
  scheduled: (event, env, exec) => runScheduled(event.cron, new Date(event.scheduledTime), env, exec),
} satisfies ExportedHandler<Env>;

/** Cloudflare looks for the class behind the GOVERNOR binding here. */
export { Governor } from '../server/governor.js';
