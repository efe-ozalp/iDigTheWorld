"""
Cuts the small sample that is committed, so that tests and a fresh "npm run dev"
work without a download: every city, one town for each stretch of country without
one, and all the places around the points in points.txt.

  python3 -I data/sample.py <work folder>
"""
import math
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CITY = 100_000
EMPTY = 3  # degrees
COLUMNS = 'cell, g.id, name, lat, lon, code, cc, admin1, population, tz'


def main(work):
    db = sqlite3.connect(f'file:{work}/gazetteer.sqlite?mode=ro', uri=True)
    keep, filled, spare = {}, set(), {}
    squares = set()
    for line in open(f'{HERE}/points.txt', encoding='utf-8'):
        if line.strip() and line[0] != '#':
            lat, lon = map(float, line.split()[:2])
            row, col = int((lat + 90) * 4), int((lon + 180) * 4)
            wide = min(720, math.ceil(1 / max(0.004, math.cos(math.radians(lat)))))
            squares |= {(r, (col + c) % 1440) for r in (row - 1, row, row + 1) for c in range(-wide, wide + 1)}
    # The places tests and other modules know by id.
    named = {3117735, 5261457, 2192362, 3688689, 1850147, 3433899, 184745, 3133895, 3161732, 3160881, 2179573}
    for row in db.execute(f'SELECT {COLUMNS}, wikidata IS NOT NULL, page FROM gazetteer g LEFT JOIN articles a ON a.id = g.id'):
        *place, linked, page = row
        cell, gid, _, lat, lon, _, _, _, population, _ = place
        block = (math.floor(lat / EMPTY), math.floor(lon / EMPTY))
        # Around a test point, enough of the villages to make the choice a real one.
        if population >= CITY or gid in named or (divmod(cell, 1440) in squares and (population > 500 or linked or abs(lat) > 50)):
            keep[gid] = place
            filled.add(block)
        else:
            best = spare.get(block)
            rank = (page is not None, population)
            if best is None or rank > best[0]:
                spare[block] = (rank, place)
    for block, (_, place) in spare.items():
        if block not in filled:
            keep[place[1]] = place
    rows = sorted(keep.values())
    with open(f'{HERE}/world/towns.tsv', 'w', encoding='utf-8') as f:
        f.write('cell\tid\tname\tlat\tlon\tcode\tcc\tadmin1\tpopulation\ttz\n')
        f.writelines('\t'.join(map(str, r)) + '\n' for r in rows)
    linked = 0
    with open(f'{HERE}/world/articles.tsv', 'w', encoding='utf-8') as f:
        f.write('id\tpage\tguide\twikidata\n')
        for row in db.execute('SELECT id, page, guide, wikidata FROM articles ORDER BY id'):
            if row[0] in keep:
                f.write('\t'.join('' if v is None else str(v) for v in row) + '\n')
                linked += 1
    print(f'{len(rows)} towns, {linked} with a link')


if __name__ == '__main__':
    main(sys.argv[1])
