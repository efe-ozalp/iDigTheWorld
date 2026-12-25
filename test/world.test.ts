import { beforeAll, expect, it } from 'vitest';
import points from '../data/points.txt?raw';
import { places } from '../server/places.js';
import { testCtx, testEnv } from './helpers.js';
import { loadWorld } from './world.js';

beforeAll(() => loadWorld(testEnv.CONTENT));

const rows = points.split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => { const [lat, lon, ...e] = l.split(' '); return [Number(lat), Number(lon), e.join(' ')] as const; });
it('probe', async () => {
  const t = Date.now();
  const out: string[] = [];
  for (const [lat, lon, want] of rows) {
    const { place: p } = await places.at({ lat, lon }, testCtx(), { wait: false });
    out.push(`${lat} ${lon} | ${want} | ${p.placeId} | ${p.name} | ${p.region} | ${p.country} | ${p.timeZone}`);
  }
  console.log(out.join('\n') + `\n${Date.now() - t} ms`);
  expect(1).toBe(1);
}, 60000);
