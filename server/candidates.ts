import { FIXTURE_LAND } from './fixtures.js';
import type { Candidate, CandidateModule } from './modules.js';

/**
 * Places good enough to hide a sticker in.
 *
 * FOUNDATION VERSION: the fixtures. The data agent owns this file and answers
 * from the candidates table instead.
 */
const REGIONS: Record<string, Pick<Candidate, 'continent' | 'subregion'>> = {
  ES: { continent: 'EU', subregion: 'Southern Europe' },
  US: { continent: 'NA', subregion: 'Northern America' },
  NZ: { continent: 'OC', subregion: 'Australia and New Zealand' },
  CO: { continent: 'SA', subregion: 'South America' },
  JP: { continent: 'AS', subregion: 'Eastern Asia' },
  AR: { continent: 'SA', subregion: 'South America' },
  KE: { continent: 'AF', subregion: 'Eastern Africa' },
};

export const candidates: CandidateModule = {
  async list() {
    return FIXTURE_LAND.map((place) => ({
      placeId: place.placeId!,
      name: place.name,
      country: place.country,
      lat: place.lat,
      lon: place.lon,
      isOcean: false,
      quality: 80,
      ...REGIONS[place.countryCode!],
    }));
  },
};
