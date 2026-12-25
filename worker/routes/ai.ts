import { POST as legacyCard } from '../../api/card.js';
import type { Route } from '../../server/modules.js';

/** Owner: AI. */
export const aiRoutes: Route[] = [
  // The hackathon version, until stored cards replace it.
  { method: 'POST', path: '/api/card', handler: (request) => legacyCard(request) },
];
