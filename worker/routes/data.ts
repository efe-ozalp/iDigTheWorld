import { HttpError, publicJson, readPoint } from '../../server/http.js';
import type { Route } from '../../server/modules.js';
import { places } from '../../server/places.js';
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
];
