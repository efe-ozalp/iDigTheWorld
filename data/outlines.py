"""
Turns the Natural Earth layers into two small tables the server can answer from:

  areas.tsv     every sea, large lake, region and country: its id, name and articles
  outlines.tsv  which of them covers which part of the world, cut into square tiles

  python3 data/outlines.py <work folder> <output folder>

A tile is split in four until it holds few enough corners to test in no time, so
the open Pacific is one row and the Norwegian coast is many. The server reads
one row per lookup instead of loading a map of the world.
"""
import csv
import json
import math
import re
import sqlite3
import sys
import unicodedata

import shapefile
from wikimedia import Wikimedia

# Shores to about a kilometre, which is finer than a click on a globe. Borders between
# regions matter only where no town is near, so those can be rougher.
SHORE = 0.01
BORDER = 0.025
MAX_CORNERS = 130
MAX_LEVEL = 7
ROOT = 45.0

LAKE_KM2 = 500
# Salt pans that are dry in most years, seas and lakes that have since dried up or drained.
DRY = {'Lake Eyre North', 'Lake Eyre South', 'Lake Torrens', 'Lake Gairdner', 'Lake Mackay', 'Lake Frome', 'Lake Barlee',
       'Lake Carnegie', 'Lake Moore', 'Lake Everard', 'Lake Disappointment', 'Lake Amadeus', 'Lake Carey', 'Lake Cowan',
       'Lake Wells', 'Lake Ballard', 'Lake Tuz', 'Lago Poopó', 'South Aral Sea', 'Kakhovka Reservoir', 'Chew Bahir', 'Syvash',
       'Lake Hammar', 'Ebinur Hu'}

# Natural Earth's own spelling reads better in English than the Wikidata label it carries, or needs its case fixed.
KEEP_NAME = {'North Atlantic Ocean', 'South Atlantic Ocean', 'North Pacific Ocean', 'South Pacific Ocean', 'Cook Inlet',
             'Yangtze River', 'Amazon River', 'Hangzhou Bay', 'Strait of Singapore', 'Straits of Florida', 'Tatar Strait',
             'Garabogaz Bay', 'Uummannaq Fjord', 'Gulf St. Vincent'}

# Where Natural Earth draws a line GeoNames does not, the name follows GeoNames: one
# source for every name in the app. The rest have no agreed country, so none is given.
SAME_AS_COUNTRY = {'Somaliland': 'SO', 'Northern Cyprus': 'CY', 'Dhekelia': 'CY', 'Akrotiri': 'CY', 'Guantanamo Bay USNB': 'CU',
                   'Baykonur lease in Qyzylorda': 'KZ', 'UNDOF': 'SY', 'Cocos (Keeling) Islands': 'CC', 'Christmas Island': 'CX',
                   'Coral Sea Islands': 'AU', 'Clipperton Island': 'FR'}
NO_COUNTRY = {'Kashmir': 'Siachen Glacier', 'Spratly Islands': 'Spratly Islands', 'Paracel Islands': 'Paracel Islands',
              'Scarborough Reef': 'Scarborough Reef'}
# Regions redrawn since Natural Earth's last edition: the country is the honest answer.
REDRAWN = {'GL-QA': 'GL'}
# Regions Natural Earth draws for Morocco in what GeoNames lists as Western Sahara.
LISTED_UNDER = {'MA-15': 'EH', 'MA-16': 'EH'}


def slug(text):
    flat = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', flat).strip('-')


def plain_title(title):
    """"Georgian Bay (Ontario)" and "Madre, Laguna" without their tie-breakers."""
    return re.sub(r'\s*\(.*?\)$', '', title).split(',')[0]


def simplify(ring, tolerance):
    """Douglas-Peucker without recursion. Rings shorter than a click are dropped by the caller."""
    if len(ring) < 5:
        return ring
    keep = bytearray(len(ring))
    keep[0] = keep[-1] = 1
    # A closed ring starts and ends at one point, so split it at its farthest corner first.
    far = max(range(len(ring)), key=lambda i: (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2)
    keep[far] = 1
    stack = [(0, far), (far, len(ring) - 1)]
    limit = tolerance ** 2
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        (ax, ay), (bx, by) = ring[a], ring[b]
        dx, dy = bx - ax, by - ay
        length = dx * dx + dy * dy
        worst, at = 0.0, 0
        for i in range(a + 1, b):
            px, py = ring[i][0] - ax, ring[i][1] - ay
            t = (px * dx + py * dy) / length if length else 0.0
            t = 0.0 if t < 0 else 1.0 if t > 1 else t
            d = (px - t * dx) ** 2 + (py - t * dy) ** 2
            if d > worst:
                worst, at = d, i
        if worst > limit:
            keep[at] = 1
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(ring, keep) if k]


def clip(ring, axis, edge, above):
    """The part of a ring on one side of a line (Sutherland-Hodgman)."""
    out = []
    px = ring[-1]
    pin = px[axis] >= edge if above else px[axis] <= edge
    for q in ring:
        qin = q[axis] >= edge if above else q[axis] <= edge
        if qin != pin:
            t = (edge - px[axis]) / (q[axis] - px[axis])
            other = px[1 - axis] + t * (q[1 - axis] - px[1 - axis])
            out.append((edge, other) if axis == 0 else (other, edge))
        if qin:
            out.append(q)
        px, pin = q, qin
    return out


def clip_box(rings, west, south, east, north):
    out = []
    for ring in rings:
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]
        if max(xs) <= west or min(xs) >= east or max(ys) <= south or min(ys) >= north:
            continue
        for axis, edge, above, needed in ((0, west, True, min(xs) < west), (0, east, False, max(xs) > east),
                                          (1, south, True, min(ys) < south), (1, north, False, max(ys) > north)):
            if needed and ring:
                ring = clip(ring, axis, edge, above)
        if len(ring) >= 3:
            out.append(ring)
    return out


def ring_area(ring):
    return sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1])) / 2


def covers(rings, size):
    """Whether what is left of an area is the whole tile."""
    return abs(abs(sum(ring_area(r) for r in rings)) - size * size) < size * size * 1e-6 and all(
        len(r) <= 8 for r in rings)


def tile_key(level, row, col):
    return level * 1_048_576 + row * 1024 + col


def tiles(entries):
    """Yields (key, [[place id, ring, ...], ...]) for the whole world. Entries are most local first."""

    def split(level, row, col, inside):
        size = ROOT / 2 ** level
        west, south = col * size - 180, row * size - 90
        kept = []
        for place, rings in inside:
            whole = covers(rings, size)
            kept.append((place, None if whole else rings))
            if whole:
                break
        corners = sum(len(r) for _, rings in kept if rings for r in rings)
        if corners <= MAX_CORNERS or level == MAX_LEVEL:
            body = []
            for place, rings in kept:
                flat = [[v for x, y in ring for v in (round((x - west) * 1000), round((y - south) * 1000))] for ring in rings or []]
                body.append([place, *flat])
            if body:
                yield tile_key(level, row, col), body
            return
        half = size / 2
        for r in (0, 1):
            for c in (0, 1):
                w, s = west + c * half, south + r * half
                part = []
                for place, rings in kept:
                    cut = [[(w, s), (w + half, s), (w + half, s + half), (w, s + half)]] if rings is None else clip_box(
                        rings, w, s, w + half, s + half)
                    if cut:
                        part.append((place, cut))
                yield from split(level + 1, row * 2 + r, col * 2 + c, part)

    for row in range(4):
        for col in range(8):
            box = (col * ROOT - 180, row * ROOT - 90, (col + 1) * ROOT - 180, (row + 1) * ROOT - 90)
            inside = [(place, cut) for place, rings in entries if (cut := clip_box(rings, *box))]
            yield from split(0, row, col, inside)


def inner_point(rings):
    """A point well inside an area, for its pin: the best of a coarse grid."""
    ring = max(rings, key=lambda r: abs(ring_area(r)))
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    best, at = -1.0, ring[0]
    corners = [p for r in rings for p in r][::max(1, sum(map(len, rings)) // 400)]
    for i in range(1, 24):
        for j in range(1, 24):
            x, y = min(xs) + (max(xs) - min(xs)) * i / 24, min(ys) + (max(ys) - min(ys)) * j / 24
            if not inside(x, y, rings):
                continue
            squash = math.cos(math.radians(y))
            d = min(((x - a) * squash) ** 2 + (y - b) ** 2 for a, b in corners)
            if d > best:
                best, at = d, (x, y)
    return round(at[1], 2), round(at[0], 2)


def inside(x, y, rings):
    odd = False
    for ring in rings:
        for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                odd = not odd
    return odd


def nautical(lon):
    hours = math.floor(lon / 15 + 0.5)
    return 'Etc/GMT' if hours == 0 else f'Etc/GMT{"-" if hours > 0 else "+"}{abs(hours)}'


def lake_names(work, pages, rows):
    """The English names of the lakes: their articles' titles. Natural Earth has "Represa Itaipu" and "Tai Hu"."""
    wanted = {pages[r['wikidataid']][0] for r in rows if pages.get(r['wikidataid'], [''])[0]}
    names = {}
    for answer in Wikimedia(work).batches('en.wikipedia.org', 'pageids', sorted(wanted, key=int), action='query', prop='info'):
        for page in answer['query']['pages']:
            if 'title' in page:
                names[str(page['pageid'])] = plain_title(page['title'])
    return {r['wikidataid']: names.get(pages.get(r['wikidataid'], [''])[0], '') for r in rows}


def main(work, out):
    pages = {}
    for line in open(f'{work}/pages.tsv', encoding='utf8'):
        qid, page, guide, _ = line.rstrip('\n').split('\t')
        pages[qid] = (page, guide)
    admin1 = {}
    for line in open(f'{work}/geonames/admin1CodesASCII.txt', encoding='utf8'):
        code, name, *_ = line.split('\t')
        admin1[code] = name
    countries = {}
    for line in open(f'{work}/geonames/countryInfo.txt', encoding='utf8'):
        if not line.startswith('#'):
            a = line.rstrip('\n').split('\t')
            countries[a[0]] = {'name': a[4], 'capital': a[5]}

    # The time zone of a region is that of its largest town.
    db = sqlite3.connect(f'file:{work}/gazetteer.sqlite?mode=ro', uri=True)
    zone, capital = {}, {}
    for cc, a1, tz, lat, lon, code, _ in db.execute('SELECT cc,admin1,tz,lat,lon,code,max(population) FROM gazetteer GROUP BY cc,admin1,code="PPLC"'):
        zone.setdefault(f'{cc}.{a1}', tz)
        if code == 'PPLC':
            capital[cc] = (lat, lon, tz)
    for cc, tz, lat, lon, _ in db.execute('SELECT cc,tz,lat,lon,max(population) FROM gazetteer GROUP BY cc'):
        capital.setdefault(cc, (lat, lon, tz))

    capital.pop('AQ')  # A research station is not one.
    zones = {}
    for cc, a1, tz, n in db.execute('SELECT cc,admin1,tz,count(*) FROM gazetteer GROUP BY cc,admin1,tz'):
        for key in (f'{cc}.{a1}', cc):
            counts = zones.setdefault(key, {})
            counts[tz] = counts.get(tz, 0) + n
    # A few places on a border are always filed under the wrong zone.
    one_zone = {key for key, counts in zones.items() if max(counts.values()) >= 0.98 * sum(counts.values())}

    areas, entries, by_code = {}, [], {}

    def add(place_id, name, region, cc, water, rings, qid, tz=None, clock='map'):
        """clock says how a point in the area finds its time zone: 'own' is the
        area's everywhere, 'map' is looked up, 'ship' is nautical time."""
        page, guide = pages.get(qid, ('', ''))
        if place_id not in areas:
            lat, lon = inner_point(rings) if rings else capital[cc][:2]
            areas[place_id] = {'id': place_id, 'name': name, 'region': region, 'country': countries.get(cc, {}).get('name', ''),
                               'cc': cc, 'ocean': int(water), 'lat': lat, 'lon': lon, 'tz': tz or nautical(lon), 'clock': clock,
                               'wikidata': qid, 'page': page, 'guide': guide}

    def outline(place_id, rings):
        small = [s for r in rings if len(s := simplify(r, SHORE if place_id.startswith('sea:') else BORDER)) >= 4]
        if small:
            entries.append((place_id, small))

    # Water, most local first: a bay inside a sea inside an ocean goes by the bay's name.
    water = []
    for row, rings in shapefile.read(f'{work}/ne', 'ne_10m_geography_marine_polys'):
        name = row['name']
        if not name or not rings:
            continue
        if name in ('SOUTHERN OCEAN', 'INDIAN OCEAN'):
            name = name.title()
        elif row['name_en'] and name not in KEEP_NAME:
            name = row['name_en']
        water.append((float(row['scalerank']), name, rings, row['wikidataid'], 'map' if name == 'Caspian Sea' else 'ship'))
    lakes = [(row, rings) for row, rings in shapefile.read(f'{work}/ne', 'ne_10m_lakes') if row['name'] and row['name'] not in DRY and rings
             and abs(sum(map(ring_area, rings))) * 111.3 ** 2 * math.cos(math.radians(rings[0][0][1])) >= LAKE_KM2]
    named = lake_names(work, pages, [row for row, _ in lakes])
    for row, rings in lakes:
        name = named[row['wikidataid']] or re.sub(r'\s+', ' ', row['name'])
        water.append((20 + float(row['scalerank']), name, rings, row['wikidataid'], 'map'))
    for _, name, rings, qid, clock in sorted(water, key=lambda w: -w[0]):
        place_id = f'sea:{slug(name)}'
        add(place_id, name, '', '', True, rings, qid, clock=clock)
        outline(place_id, rings)

    # Land: every state and province, then the countries themselves for the few
    # that have none and as the wider place a region belongs to.
    codes = {}
    provinces = [(r, s) for r, s in shapefile.read(f'{work}/ne', 'ne_10m_admin_1_states_provinces') if s]
    provinces.sort(key=lambda p: -abs(sum(ring_area(r) for r in p[1])))
    for row, _ in provinces:
        codes[row['gn_a1_code']] = codes.get(row['gn_a1_code'], 0) + 1
    for row, rings in provinces:
        name, iso, gn = row['name'], row['iso_3166_2'].rstrip('~'), row['gn_a1_code']
        cc = gn[:2] if re.match(r'^[A-Z]{2}\.', gn) else row['iso_a2']
        if name in NO_COUNTRY and row['iso_a2'].startswith('-'):
            place_id = f'land:{slug(NO_COUNTRY[name])}'
            add(place_id, NO_COUNTRY[name], '', '', False, rings, row['wikidataid'], 'Asia/Shanghai' if 'Is' in name else None)
            outline(place_id, rings)
            continue
        cc = SAME_AS_COUNTRY.get(name, cc) if row['iso_a2'].startswith('-') or name == 'UNDOF' else cc
        cc = LISTED_UNDER.get(iso, cc)
        label = admin1[gn] if gn in admin1 and codes[gn] == 1 else row['name_en'] or name
        alone = not label or label == countries[cc]['name'] or name in SAME_AS_COUNTRY or iso in REDRAWN or iso in LISTED_UNDER or cc == 'AQ'
        if alone:
            place_id = f'land:{cc}'
        else:
            place_id = f'land:{iso}'
            if place_id in areas and areas[place_id]['name'] != label:
                place_id += f'-{slug(label)}'
        if not alone:
            add(place_id, label, '', cc, False, rings, row['wikidataid'], zone.get(gn) or capital.get(cc, (0, 0, None))[2],
                'own' if gn in one_zone else 'map')
            if gn in admin1 and codes[gn] == 1:
                by_code[gn] = place_id
        outline(place_id, rings)

    units = {}
    for row, rings in shapefile.read(f'{work}/ne', 'ne_10m_admin_0_map_units'):
        cc = row['iso_a2_eh']
        if cc in countries and (cc not in units or row['type'] in ('Sovereign country', 'Country', 'Sovereignty')):
            units[cc] = (row['wikidataid'], rings)
    for cc in countries:
        if cc in capital or cc in units:
            qid, rings = units.get(cc, ('', []))
            drawn = any(p.split(':')[1].split('-')[0] == cc for p, _ in entries)
            add(f'land:{cc}', countries[cc]['name'], '', cc, False, rings if cc not in capital else [], qid,
                capital.get(cc, (0, 0, None))[2], 'own' if cc in one_zone else 'map')
            if rings and not drawn:
                outline(f'land:{cc}', rings)
    missing = {p for p, _ in entries} - set(areas)
    assert not missing, missing

    with open(f'{out}/areas.tsv', 'w', encoding='utf8', newline='') as f:
        writer = csv.DictWriter(f, list(next(iter(areas.values()))), delimiter='\t', quoting=csv.QUOTE_NONE, quotechar=None, lineterminator='\n')
        writer.writeheader()
        writer.writerows(sorted(areas.values(), key=lambda a: a['id']))
    with open(f'{out}/regions.tsv', 'w', encoding='utf8') as f:
        f.write('code\tname\tarea\n')
        f.writelines(f'{code}\t{name}\t{by_code.get(code, "")}\n' for code, name in sorted(admin1.items()))
    count = size = most = 0
    with open(f'{out}/outlines.tsv', 'w', encoding='utf8') as f:
        f.write('tile\tbody\n')
        for key, body in tiles(entries):
            text = json.dumps(body, separators=(',', ':'), ensure_ascii=False)
            f.write(f'{key}\t{text}\n')
            count, size, most = count + 1, size + len(text), max(most, len(text))
    print(f'{len(areas)} areas ({len(lakes)} lakes), {count} tiles, {size / 1e6:.1f} MB, largest tile {most / 1e3:.1f} KB')


if __name__ == '__main__':
    main(*sys.argv[1:3])
