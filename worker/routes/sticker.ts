import type { DigResponse } from '../../shared/contracts.js';
import { requireAdmin } from '../../server/admin.js';
import { preview, skip } from '../../server/daily/admin.js';
import { serveArt } from '../../server/daily/artwork.js';
import { readRequestId, startDig, surface, swim } from '../../server/daily/digs.js';
import { checkTomorrow, fillReserve, rescueToday } from '../../server/daily/reserve.js';
import { claim, daily, myDaily, openHint } from '../../server/daily/today.js';
import { HttpError, privateJson, publicJson, readObject, readPoint } from '../../server/http.js';
import type { Ctx, Route } from '../../server/modules.js';
import { players } from '../../server/players.js';
import type { Job } from '../jobs.js';

/** The player asking, for routes that make no sense without one. */
async function knownPlayer(request: Request, ctx: Ctx): Promise<number> {
  const player = await players.current(request, ctx);
  if (!player) throw new HttpError(401, 'no_player');
  return player.playerId;
}

/** Owner: sticker. The rules behind each route are in docs/CONTRACTS.md, section 4. */
export const stickerRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/digs',
    async handler(request, ctx) {
      const { origin, requestId } = await readObject(request);
      if (typeof origin !== 'object' || origin === null) throw new HttpError(400, 'bad_request');
      const { lat, lon } = origin as Record<string, unknown>;
      const point = readPoint(lat, lon);
      const repeat = readRequestId(requestId);
      const { playerId, setCookie } = await players.ensure(request, ctx);
      return privateJson((await startDig(playerId, point, repeat, ctx)) satisfies DigResponse, { setCookie });
    },
  },
  {
    method: 'POST',
    path: '/api/digs/:digId/surface',
    handler: async (request, ctx) => privateJson(await surface(await knownPlayer(request, ctx), ctx.params.digId, ctx)),
  },
  {
    method: 'POST',
    path: '/api/digs/:digId/swim',
    handler: async (request, ctx) => privateJson(await swim(await knownPlayer(request, ctx), ctx.params.digId, ctx)),
  },
  {
    method: 'GET',
    path: '/api/daily',
    async handler(_request, ctx) {
      const { body, maxAgeSeconds } = await daily(ctx);
      return publicJson(body, maxAgeSeconds);
    },
  },
  {
    method: 'GET',
    path: '/api/daily/me',
    handler: async (request, ctx) => privateJson(await myDaily(await knownPlayer(request, ctx), ctx)),
  },
  {
    method: 'POST',
    path: '/api/daily/hints',
    async handler(request, ctx) {
      const { level } = await readObject(request);
      const known = (await players.current(request, ctx))?.playerId ?? null;
      let setCookie: string | undefined;
      const create = async () => {
        const made = await players.ensure(request, ctx);
        setCookie = made.setCookie;
        return made.playerId;
      };
      const hint = await openHint(level, known, create, ctx);
      return privateJson(hint, { setCookie });
    },
  },
  {
    method: 'POST',
    path: '/api/daily/claim',
    async handler(request, ctx) {
      const { digId } = await readObject(request);
      return privateJson(await claim(await knownPlayer(request, ctx), digId, ctx));
    },
  },
  {
    method: 'GET',
    path: '/api/stickers/:artId.svg',
    handler: (_request, ctx) => serveArt(ctx.params.artId, ctx),
  },
  {
    method: 'GET',
    path: '/api/admin/daily',
    async handler(request, ctx) {
      await requireAdmin(request, ctx);
      return privateJson(await preview(new URL(request.url).searchParams.get('day'), ctx));
    },
  },
  {
    method: 'POST',
    path: '/api/admin/daily/skip',
    async handler(request, ctx) {
      await requireAdmin(request, ctx);
      return privateJson(await skip(await readObject(request), ctx));
    },
  },
];

export const stickerJobs: Job[] = [
  { cron: '5 0 * * *', name: 'sticker: rescue today', run: (ctx) => rescueToday(ctx) },
  { cron: '0 12 * * *', name: 'sticker: fill the reserve', run: (ctx) => fillReserve(ctx) },
  { cron: '0 23 * * *', name: 'sticker: check tomorrow', run: (ctx) => checkTomorrow(ctx) },
];
