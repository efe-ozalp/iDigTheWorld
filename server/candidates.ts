import type { Candidate, CandidateModule } from './modules.js';

/**
 * Places good enough to hide a sticker in. They are chosen and scored offline by
 * data/candidates.mjs, which also says which places are left out and why; this
 * only reads the result.
 */
export const candidates: CandidateModule = {
  async list(ctx) {
    const { results } = await ctx.env.CONTENT.prepare(
      `SELECT c.place_id AS placeId, p.name, p.country, p.lat, p.lon, c.continent, c.subregion, c.is_ocean AS isOcean, c.quality
         FROM candidates c JOIN places p USING (place_id)`,
    ).all<Omit<Candidate, 'isOcean'> & { isOcean: number }>();
    return results.map((row) => ({ ...row, isOcean: row.isOcean === 1 }));
  },
};
