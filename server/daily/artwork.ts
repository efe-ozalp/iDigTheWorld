import type { Day } from '../../shared/contracts.js';
import { dayOf, HttpError } from '../http.js';
import type { Candidate, Ctx, PlaceModule } from '../modules.js';
import { drawSticker, sceneFor } from './art/index.js';
import { secureRandom } from './pick.js';

/** Where the artwork is kept in the bucket. The id is 128 random bits, so an address cannot be guessed. */
const keyOf = (artId: string) => `stickers/${artId}.svg`;

/** The address a browser loads a sticker from. Given out only once the sticker has been found. */
export const artUrl = (artId: string): string => `/api/stickers/${artId}.svg`;

/** Draws a day's sticker and stores it. */
export async function drawArt(artId: string, day: Day, target: Candidate, places: PlaceModule, ctx: Ctx): Promise<void> {
  const place = await places.byId(target.placeId, ctx);
  const svg = drawSticker({
    place: target.name,
    country: target.country,
    day,
    scene: sceneFor(
      { name: target.name, isOcean: target.isOcean, lat: target.lat, subregion: target.subregion, text: place?.summary ?? '' },
      secureRandom,
    ),
    random: secureRandom,
  });
  await ctx.env.ART.put(keyOf(artId), svg, { httpMetadata: { contentType: 'image/svg+xml' }, customMetadata: { day } });
}

export async function deleteArt(artId: string, ctx: Ctx): Promise<void> {
  await ctx.env.ART.delete(keyOf(artId));
}

/** The drawing as text, for the admin preview, which may look before the day begins. */
export async function readArt(artId: string, ctx: Ctx): Promise<string | null> {
  return (await ctx.env.ART.get(keyOf(artId)))?.text() ?? null;
}

/**
 * The picture, for GET /api/stickers/:artId.svg. Art whose day has not begun
 * is answered exactly like art that does not exist, so even a leaked id is no
 * use early.
 */
export async function serveArt(artId: string, ctx: Ctx): Promise<Response> {
  const file = /^[\w-]{22}$/.test(artId) ? await ctx.env.ART.get(keyOf(artId)) : null;
  if (!file || !file.customMetadata?.day || file.customMetadata.day > dayOf(ctx.now())) {
    await file?.body.cancel();
    throw new HttpError(404, 'not_found');
  }
  return new Response(await file.text(), {
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
