import type { PlaceResponse } from '../../shared/contracts';
import type { LatLon, Place } from '../../shared/types';
import { api } from './api';

/** A place, plus short facts about it for the origin card and the field notes. */
export interface PlaceLookup {
  place: Place;
  facts: string[];
  /** What is known about the place in a few sentences. The cards are written from the server's own sources. */
  grounding: string;
}

/** The server gives up on Wikipedia before this, and answers with what it has. */
const TIMEOUT_MS = 6000;

const asLookup = ({ place, facts }: { place: Place; facts: string[] }): PlaceLookup => ({
  place,
  facts,
  grounding: [place.summary, ...facts].filter(Boolean).join(' '),
});

async function build({ lat, lon }: LatLon): Promise<PlaceLookup | null> {
  const answer = await api.get<PlaceResponse>(`/api/place?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`, TIMEOUT_MS);
  if (answer.ok && !answer.data.thin) return asLookup(answer.data);
  // The server has a name but no words yet, or could not be reached. The code
  // and data for asking Wikipedia from here are fetched only now.
  const known = answer.ok ? answer.data : null;
  try {
    const { completeAlone, findAlone } = await import('./unaided');
    const found = known ? await completeAlone(known) : await findAlone({ lat, lon });
    return found && asLookup(found);
  } catch {
    return known && asLookup(known);
  }
}

const cache = new Map<string, Promise<PlaceLookup | null>>();
const keyOf = ({ lat, lon }: LatLon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

/** Remembers an answer that came with another one, so that it need not be asked for. */
export function rememberPlace(point: LatLon, answer: PlaceResponse): void {
  if (!answer.thin) cache.set(keyOf(point), Promise.resolve(asLookup(answer)));
}

/**
 * Finds out what is at a coordinate: its name, a summary, a photo and its time
 * zone. Every source has a timeout and a fallback, and this never rejects: it
 * resolves with null when nothing at all could be found. Results are
 * remembered by coordinates rounded to 0.01°.
 */
export function lookupPlace(point: LatLon): Promise<PlaceLookup | null> {
  const key = keyOf(point);
  let pending = cache.get(key);
  if (!pending) {
    pending = build(point).catch((err) => {
      console.error('Place lookup failed:', err);
      return null;
    });
    cache.set(key, pending);
    // A failed lookup should be retried next time, not remembered.
    void pending.then((result) => {
      if (!result) cache.delete(key);
    });
  }
  return pending;
}
