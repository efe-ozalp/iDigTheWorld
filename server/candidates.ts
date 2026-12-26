import type { Candidate, CandidateModule } from './modules.js';
import { disputedAt, nameOf } from './places/naming.js';

/**
 * Places good enough to hide a sticker in. They are chosen and scored offline by
 * data/candidates.mjs, which also says which places are left out and why; this
 * only reads the result, without any place that has lost its text or photo to an admin.
 */
export const candidates: CandidateModule = {
  async list(ctx) {
    const { results } = await ctx.env.CONTENT.prepare(
      `SELECT c.place_id AS placeId, p.name, p.country, p.lat, p.lon, c.continent, c.subregion, c.is_ocean AS isOcean, c.quality
         FROM candidates c JOIN places p USING (place_id)
        WHERE place_id NOT IN (SELECT place_id FROM hidden_texts)
          AND c.photo_page_url NOT IN (SELECT page_url FROM banned_photos)`,
    ).all<Omit<Candidate, 'isOcean'> & { isOcean: number }>();
    return results.map((row) => {
      const isOcean = row.isOcean === 1;
      return { ...row, name: nameOf(row.placeId, row.name), country: !isOcean && disputedAt(row) ? '' : row.country, isOcean };
    });
  },
};
