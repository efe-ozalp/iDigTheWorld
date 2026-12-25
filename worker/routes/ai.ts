import type { Route } from '../../server/modules.js';
import { listReports, manageCard, manageCards } from './ai/admin.js';
import { getCards, postCard } from './ai/cards.js';
import { reportCard } from './ai/report.js';

/** Owner: AI. */
export const aiRoutes: Route[] = [
  { method: 'GET', path: '/api/cards', handler: getCards },
  { method: 'POST', path: '/api/card', handler: postCard },
  { method: 'POST', path: '/api/card/report', handler: reportCard },
  { method: 'GET', path: '/api/admin/reports', handler: listReports },
  { method: 'POST', path: '/api/admin/cards', handler: manageCards },
  { method: 'POST', path: '/api/admin/cards/:id', handler: manageCard },
];
