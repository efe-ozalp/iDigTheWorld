import { dayOf, HttpError, noContent, privateJson, readObject } from '../../server/http.js';
import { limits, overLimit } from '../../server/limits.js';
import type { Ctx, Route } from '../../server/modules.js';
import { addSticker, clearCookie, identify, newToken, players } from '../../server/players.js';
import type { LinkResponse, PassportResponse, PassportSticker, Player } from '../../shared/contracts.js';
import { COLLECTIBLES, isCollectible, MAX_TILT, onThePages } from '../../shared/passport.js';
import type { Job } from '../jobs.js';
import { exportPlayer, readPassport, readPlayer } from './passport/book.js';
import { cleanUp } from './passport/cleanup.js';
import { deletePlayer, joinDevice } from './passport/join.js';
import { makeKey, playerWithKey } from './passport/key.js';

const HOUR = 3600;
/** Only wrong keys count, so a whole class can move its passports in one lesson. Guessing one of 2^66 this way is hopeless. */
const WRONG_KEYS_PER_HOUR = 100;
/** Far more stickers than an old browser passport could hold. */
const MAX_IMPORT = 100;

/** For routes that need a passport to exist already. */
async function holder(request: Request, ctx: Ctx) {
  const device = await identify(request, ctx);
  if (!device) throw new HttpError(401, 'no_player');
  return device;
}

function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new HttpError(400, 'bad_request');
  return value;
}

/** The stickers of an old passport that we know. Pictures and names in it are never looked at. */
function readImport(body: Record<string, unknown>) {
  const { version, stickers } = body;
  if (version !== 1 || !Array.isArray(stickers) || stickers.length > MAX_IMPORT) throw new HttpError(400, 'bad_request');
  const known = new Map<string, { x: number; y: number; tilt: number }>();
  for (const sticker of stickers as unknown[]) {
    if (typeof sticker !== 'object' || sticker === null) throw new HttpError(400, 'bad_request');
    const { id, x, y, tilt } = sticker as Record<string, unknown>;
    if (typeof id !== 'string') throw new HttpError(400, 'bad_request');
    const at = { ...onThePages(number(x), number(y)), tilt: Math.max(-MAX_TILT, Math.min(MAX_TILT, number(tilt))) };
    if (isCollectible(id)) known.set(id, at);
  }
  return known;
}

/** Owner: passport. */
export const passportRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/player',
    async handler(request, ctx) {
      const device = await identify(request, ctx);
      const player = device && (await readPlayer(device.playerId, ctx));
      return privateJson({ player } satisfies { player: Player | null }, { setCookie: device?.setCookie });
    },
  },
  {
    method: 'GET',
    path: '/api/player/export',
    async handler(request, ctx) {
      const { playerId } = await holder(request, ctx);
      const response = privateJson(await exportPlayer(playerId, ctx));
      response.headers.set('Content-Disposition', `attachment; filename="idigtheworld-passport-${dayOf(ctx.now())}.json"`);
      return response;
    },
  },
  {
    method: 'DELETE',
    path: '/api/player',
    async handler(request, ctx) {
      if ((await readObject(request)).confirm !== true) throw new HttpError(400, 'bad_request');
      // Asking again after an answer got lost is fine: there is nothing left to delete.
      const device = await identify(request, ctx);
      if (device) await deletePlayer(device.playerId, ctx);
      return noContent(clearCookie(request, ctx));
    },
  },
  {
    method: 'POST',
    path: '/api/player/key',
    async handler(request, ctx) {
      const { playerId, setCookie } = await holder(request, ctx);
      return privateJson({ key: await makeKey(playerId, ctx) }, { setCookie });
    },
  },
  {
    method: 'POST',
    path: '/api/player/link',
    async handler(request, ctx) {
      const { key } = await readObject(request);
      if (typeof key !== 'string') throw new HttpError(400, 'bad_request');
      const network = await limits.network(request, ctx);
      const refuse = () => {
        const retryAfter = HOUR - (Math.floor(ctx.now().getTime() / 1000) % HOUR);
        return new HttpError(429, 'rate_limited', { retryAfter });
      };
      if (await overLimit('link', network, WRONG_KEYS_PER_HOUR, HOUR, ctx)) throw refuse();
      const into = await playerWithKey(key, ctx);
      if (into === null) {
        // Of many wrong keys sent at once, those past the limit are refused here.
        const counted = await limits.take('link', network, WRONG_KEYS_PER_HOUR, HOUR, ctx);
        throw counted ? new HttpError(404, 'not_found') : refuse();
      }

      const device = await identify(request, ctx);
      const token = device ? null : await newToken(request, ctx);
      const joined = await joinDevice(token ? { hash: token.hash, day: dayOf(ctx.now()) } : device!, into, ctx);
      return privateJson(joined satisfies LinkResponse, { setCookie: token?.setCookie ?? device!.setCookie });
    },
  },
  {
    method: 'GET',
    path: '/api/passport',
    async handler(request, ctx) {
      const { playerId, setCookie } = await holder(request, ctx);
      const cursor = new URL(request.url).searchParams.get('stamps');
      return privateJson((await readPassport(playerId, cursor, ctx)) satisfies PassportResponse, { setCookie });
    },
  },
  {
    method: 'PATCH',
    path: '/api/passport/stickers/:id',
    async handler(request, ctx) {
      const { playerId } = await holder(request, ctx);
      const body = await readObject(request);
      const { x, y } = onThePages(number(body.x), number(body.y));
      const { meta } = await ctx.env.GAME.prepare('UPDATE stickers SET x = ?3, y = ?4 WHERE player_id = ?1 AND sticker_id = ?2')
        .bind(playerId, ctx.params.id, x, y)
        .run();
      if (meta.changes === 0) throw new HttpError(404, 'not_found');
      return noContent();
    },
  },
  {
    method: 'POST',
    path: '/api/passport/import',
    async handler(request, ctx) {
      const stickers = readImport(await readObject(request));
      const { playerId, setCookie } = await players.ensure(request, ctx);
      for (const [id, at] of stickers) await addSticker(playerId, { id, ...COLLECTIBLES[id], foundAt: ctx.now(), at }, ctx);
      return privateJson((await readPassport(playerId, null, ctx)) satisfies PassportResponse, { setCookie });
    },
  },
  {
    method: 'POST',
    path: '/api/passport/collectibles',
    async handler(request, ctx) {
      const { id } = await readObject(request);
      if (typeof id !== 'string') throw new HttpError(400, 'bad_request');
      if (!isCollectible(id)) throw new HttpError(404, 'not_found');
      const { playerId, setCookie } = await players.ensure(request, ctx);
      const sticker = await addSticker(playerId, { id, ...COLLECTIBLES[id], foundAt: ctx.now() }, ctx);
      return privateJson({ sticker } satisfies { sticker: PassportSticker }, { setCookie });
    },
  },
];

export const passportJobs: Job[] = [{ cron: '20 0 * * *', name: 'passport: clean up', run: (ctx) => cleanUp(ctx) }];
