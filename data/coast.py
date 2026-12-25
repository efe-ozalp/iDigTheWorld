"""
Picks the places an explorer can swim ashore at: towns on the sea or on a large
lake, about 20 km apart, and bare stretches of shore where nobody lives.

  python3 data/coast.py <work folder> server/places/coast.json

Writes one flat list: GeoNames id (0 for a bare shore), latitude, longitude, in
thousandths of a degree. The server searches it in memory, so it stays small.
"""
import json
import math
import sqlite3
import sys

import shapefile
from outlines import DRY, inside, ring_area

NEAR_SHORE_KM = 8
APART_KM = 20
BARE_KM = 60
BARE_APART_KM = 90
LAKE_KM2 = 1000


def km(a, b, x, y):
    r = math.radians
    h = math.sin(r(x - a) / 2) ** 2 + math.cos(r(a)) * math.cos(r(x)) * math.sin(r(y - b) / 2) ** 2
    return 12742 * math.asin(min(1, math.sqrt(h)))


class Grid:
    """Points by quarter-degree square, for asking what is near."""

    def __init__(self):
        self.cells = {}

    def add(self, lat, lon, value):
        self.cells.setdefault((int((lat + 90) * 4), int((lon + 180) * 4)), []).append((lat, lon, value))

    def near(self, lat, lon, reach_km):
        rows = math.ceil(reach_km / 27.8)
        cols = min(720, math.ceil(reach_km / (27.8 * max(0.02, math.cos(math.radians(min(89, abs(lat) + 0.5)))))))
        r0, c0 = int((lat + 90) * 4), int((lon + 180) * 4)
        for r in range(r0 - rows, r0 + rows + 1):
            for c in range(c0 - cols, c0 + cols + 1):
                for a, b, value in self.cells.get((r, c % 1440), ()):
                    d = km(lat, lon, a, b)
                    if d <= reach_km:
                        yield d, value


def shore_points(work):
    """The world's shores as points about 4 km apart."""
    lines = [line for _, parts in shapefile.read(f'{work}/ne', 'ne_10m_coastline') for line in parts]
    for row, rings in shapefile.read(f'{work}/ne', 'ne_10m_geography_marine_polys'):
        if row['name'] == 'Caspian Sea':
            lines += rings
    for row, rings in shapefile.read(f'{work}/ne', 'ne_10m_lakes'):
        if row['name'] and row['name'] not in DRY and rings:
            if abs(sum(map(ring_area, rings))) * 12388 * math.cos(math.radians(rings[0][0][1])) >= LAKE_KM2:
                lines += rings
    for line in lines:
        since = 1e9
        for (x0, y0), (x, y) in zip(line[:1] + line, line):
            since += math.hypot((x - x0) * math.cos(math.radians(y)), y - y0) * 111
            if since >= 4:
                since = 0
                yield y, x


def main(work, out):
    db = sqlite3.connect(f'file:{work}/gazetteer.sqlite?mode=ro', uri=True)
    shore = [(lat, lon) for lat, lon in shore_points(work)]
    wet = Grid()
    for lat, lon in shore:
        wet.add(lat, lon, None)
    # Squares with a shore in or beside them; the rest of the world need not be read.
    squares = {(r + i, (c + j) % 1440) for r, c in wet.cells for i in (-1, 0, 1) for j in (-1, 0, 1)}
    towns = []
    for cell, gid, lat, lon, code, population, page in db.execute(
            'SELECT cell, g.id, lat, lon, code, population, page FROM gazetteer g LEFT JOIN articles a ON a.id = g.id'):
        if divmod(cell, 1440) in squares and code != 'PPLL' or code == 'STNB':
            towns.append((bool(page) * 2 + math.log10(population + 1), gid, lat, lon))
    towns.sort(reverse=True)

    kept, picked = Grid(), []
    for _, gid, lat, lon in towns:
        if next(kept.near(lat, lon, APART_KM), None) is None and next(wet.near(lat, lon, NEAR_SHORE_KM), None) is not None:
            kept.add(lat, lon, gid)
            picked.append((gid, lat, lon))
    named = len(picked)

    provinces = [(min(p[0] for r in s for p in r), min(p[1] for r in s for p in r), max(p[0] for r in s for p in r),
                  max(p[1] for r in s for p in r), s) for _, s in shapefile.read(f'{work}/ne', 'ne_10m_admin_1_states_provinces') if s]
    bare = Grid()
    for lat, lon in shore:
        if next(kept.near(lat, lon, BARE_KM), None) or next(bare.near(lat, lon, BARE_APART_KM), None):
            continue
        # A step inland, so that the point is on land whichever way the outline was simplified.
        for turn in range(16):
            for step in (0.05, 0.02):
                y = lat + step * math.sin(turn * math.pi / 8)
                x = lon + step * math.cos(turn * math.pi / 8) / max(0.05, math.cos(math.radians(lat)))
                if any(w <= x <= e and s <= y <= n and inside(x, y, rings) for w, s, e, n, rings in provinces):
                    break
            else:
                continue
            bare.add(lat, lon, None)
            picked.append((0, y, x))
            break
    flat = [v for gid, lat, lon in picked for v in (gid, round(lat * 1000), round(lon * 1000))]
    with open(out, 'w') as f:
        json.dump(flat, f, separators=(',', ':'))
    print(f'{named} towns and {len(picked) - named} bare shores')


if __name__ == '__main__':
    main(*sys.argv[1:3])
