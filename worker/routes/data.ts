import { requireAdmin } from '../../server/admin.js';
import { HttpError, privateJson, publicJson, readObject, readPoint } from '../../server/http.js';
import type { Ctx, Route } from '../../server/modules.js';
import { places } from '../../server/places.js';
import { refreshCandidates } from '../../server/places/candidatesJob.js';
import { allowPhoto, banPhoto, hideText, type PlaceTakedown, showText, takedownState } from '../../server/places/takedowns.js';
import type { CoastResponse, PlaceResponse } from '../../shared/contracts.js';

const DAY = 86_400;
const pointOf = (request: Request) => {
  const query = new URL(request.url).searchParams;
  return readPoint(query.get('lat'), query.get('lon'));
};

/** Owner: data. */
export const dataRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/place',
    async handler(request, ctx) {
      const found = await places.at(pointOf(request), ctx);
      return publicJson(found satisfies PlaceResponse, found.thin ? 60 : DAY);
    },
  },
  {
    method: 'GET',
    path: '/api/coast',
    async handler(request, ctx) {
      const coast = await places.nearestCoast(pointOf(request), ctx);
      if (!coast) throw new HttpError(409, 'wrong_state');
      return publicJson(coast satisfies CoastResponse, coast.thin ? 60 : DAY);
    },
  },
  {
    method: 'POST',
    path: '/api/admin/places/:id',
    async handler(request, ctx) {
      await requireAdmin(request, ctx);
      const { action, photo } = await readObject(request);
      const { id } = ctx.params;
      if (photo !== undefined && (typeof photo !== 'string' || action !== 'allow-photo')) throw new HttpError(400, 'bad_request');
      if (action === 'hide-text') await hideText(id, ctx);
      else if (action === 'show-text') await showText(id, ctx);
      else if (action === 'ban-photo') await banPhoto(id, ctx);
      else if (action === 'allow-photo') await allowPhoto(id, photo ?? null, ctx);
      else if (action !== 'look') throw new HttpError(400, 'bad_request');
      return privateJson((await takedownState(id, ctx)) satisfies PlaceTakedown);
    },
  },
];

/** Run by worker/jobs.ts. The time is one of those in wrangler.jsonc: Sundays at 03:00 UTC. */
export const dataJobs: { cron: string; name: string; run(ctx: Ctx): Promise<void> }[] = [
  { cron: '0 3 * * SUN', name: 'data: refresh candidates', run: refreshCandidates },
];
