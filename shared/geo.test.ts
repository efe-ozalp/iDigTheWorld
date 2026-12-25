import { describe, expect, it } from 'vitest';
import { antipode, distanceKm, wrapLon } from './geo.js';

describe('antipode', () => {
  it('negates latitude and turns longitude half way round', () => {
    const underMadrid = antipode({ lat: 40.4165, lon: -3.7026 });
    expect(underMadrid.lat).toBe(-40.4165);
    expect(underMadrid.lon).toBeCloseTo(176.2974, 9);
    expect(antipode({ lat: 0, lon: 0 })).toEqual({ lat: 0, lon: -180 });
  });

  it('is its own inverse, and always as far away as Earth allows', () => {
    for (const point of [{ lat: 43.07, lon: -89.4 }, { lat: -12.5, lon: 179.5 }, { lat: 89, lon: 10 }]) {
      const back = antipode(antipode(point));
      expect(back.lat).toBeCloseTo(point.lat, 9);
      expect(back.lon).toBeCloseTo(point.lon, 9);
      expect(distanceKm(point, antipode(point))).toBeCloseTo((Math.PI * 12_742) / 2, 3);
    }
  });

  it('wraps longitudes into range', () => {
    expect(wrapLon(190)).toBe(-170);
    expect(wrapLon(-190)).toBe(170);
  });
});
