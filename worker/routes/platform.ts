import { privateJson, publicJson } from '../../server/http.js';
import type { Route } from '../../server/modules.js';
import type { HealthResponse } from '../../shared/contracts.js';

/** Owner: platform. */
export const platformRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/health',
    async handler(_request, { env }) {
      const version = env.VERSION ?? 'development';
      try {
        await env.GAME.prepare('SELECT 1').first();
        return publicJson({ ok: true, version } satisfies HealthResponse, 10);
      } catch {
        return privateJson({ ok: false, version } satisfies HealthResponse, { status: 503 });
      }
    },
  },
];
