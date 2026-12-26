"""
Builds the big half of the content database: every populated place on Earth,
and which Wikidata item, article and travel guide belong to it.

  python3 data/gazetteer.py <work folder>

Reads  <work>/geonames/{allCountries,alternateNamesV2}.txt and <work>/dumps/*.sql.gz
Writes <work>/gazetteer.sqlite, in the shape of the tables it is loaded into, and
       <work>/pages.tsv: Wikidata id, Wikipedia page id, Wikivoyage page id, lead picture
"""
import gzip
import os
import re
import sqlite3
import sys
import time
from multiprocessing import Pool

PARTS = 4
# Parts of a town, and places that are no longer there.
SKIP = {b'PPLX', b'PPLH', b'PPLQ', b'PPLW', b'PPLCH'}
LATIN = re.compile(r'[A-Za-zÀ-ɏḀ-ỿ]')


def cell_of(lat, lon):
    """The quarter-degree square a point is in. server/places/gazetteer.ts counts them the same way."""
    return min(719, int((lat + 90) * 4)) * 1440 + min(1439, int((lon + 180) * 4))


def tidy(name, plain, others):
    """The name in Latin script, without the notes some entries carry in brackets or slashes."""
    pick = next((n for n in (name, plain, *others.split(',')) if LATIN.search(n)), '')
    short = re.sub(r'\s*(\(.*?\)|/.*?/)', '', pick).strip(' ,-/')
    return short or pick


def part(job):
    """One slice of the dump. The Antarctic stations count as places: people live there."""
    path, at = job
    size = os.path.getsize(path)
    start, end, out = size * at // PARTS, size * (at + 1) // PARTS, []
    with open(path, 'rb') as f:
        if start:
            f.seek(start - 1)
            f.readline()
        while f.tell() < end:
            line = f.readline()
            c = line.split(b'\t')
            if len(c) < 18 or not (c[6] == b'P' and c[7] not in SKIP or c[7] == b'STNB' and c[8] == b'AQ'):
                continue
            if b'historical' in c[1]:
                continue
            name = tidy(c[1].decode('utf8'), c[2].decode('utf8'), c[3].decode('utf8'))
            if not name:
                continue
            lat, lon = float(c[4]), float(c[5])
            out.append((cell_of(lat, lon), int(c[0]), name, round(lat, 4), round(lon, 4), c[7].decode(), c[8].decode(),
                        c[10].decode(), int(c[14] or 0), c[17].decode()))
    return out


def pages(path):
    """Wikidata id -> page id, and page id -> free lead picture, from a page_props dump."""
    items, pictures = {}, {}
    row = re.compile(r"\((\d+),'(wikibase_item|page_image_free)','((?:[^'\\]|\\.)*)'")
    with gzip.open(path, 'rt', encoding='utf8', errors='replace') as f:
        for line in f:
            for page, key, value in row.findall(line):
                if key == 'wikibase_item':
                    items[value] = int(page)
                else:
                    pictures[int(page)] = re.sub(r'\\(.)', r'\1', value)
    return items, pictures


def main(work):
    began = time.time()
    path = f'{work}/gazetteer.sqlite'
    if os.path.exists(path):
        os.remove(path)
    db = sqlite3.connect(path)
    db.executescript('''PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-400000;
      CREATE TABLE raw (cell INT, id INT, name, lat REAL, lon REAL, code, cc, admin1, population INT, tz);
      CREATE TABLE gazetteer (cell INTEGER NOT NULL, id INTEGER NOT NULL, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
        code TEXT NOT NULL, cc TEXT NOT NULL, admin1 TEXT NOT NULL, population INTEGER NOT NULL, tz TEXT NOT NULL,
        PRIMARY KEY (cell, id)) WITHOUT ROWID;
      CREATE TABLE articles (id INTEGER PRIMARY KEY, page INTEGER, guide INTEGER, wikidata TEXT NOT NULL);
      CREATE TABLE links (id INTEGER, wikidata TEXT);''')
    dump = f'{work}/geonames/allCountries.txt'
    with Pool(PARTS) as pool:
        for rows in pool.imap(part, [(dump, i) for i in range(PARTS)]):
            db.executemany('INSERT INTO raw VALUES (?,?,?,?,?,?,?,?,?,?)', rows)
    db.executescript('INSERT INTO gazetteer SELECT * FROM raw ORDER BY cell, id; CREATE INDEX temp_id ON raw (id);')
    places = db.execute('SELECT count(*) FROM gazetteer').fetchone()[0]
    print(f'{places} places, {time.time() - began:.0f} s', flush=True)

    items, pictures = pages(f'{work}/dumps/enwiki.sql.gz')
    guides, _ = pages(f'{work}/dumps/voyage.sql.gz')
    print(f'{len(items)} articles, {len(guides)} travel guides, {time.time() - began:.0f} s', flush=True)
    with open(f'{work}/pages.tsv', 'w', encoding='utf8') as f:
        for qid in items.keys() | guides.keys():
            page = items.get(qid)
            f.write(f'{qid}\t{page or ""}\t{guides.get(qid, "")}\t{pictures.get(page, "")}\n')

    def links():
        with open(f'{work}/geonames/alternateNamesV2.txt', encoding='utf8') as f:
            for line in f:
                if '\twkdt\t' in line:
                    a = line.split('\t')
                    if a[2] == 'wkdt' and a[3].startswith('Q'):
                        yield int(a[1]), a[3]

    db.executemany('INSERT INTO links VALUES (?,?)', links())
    db.create_function('page', 1, items.get)
    db.create_function('guide', 1, guides.get)
    db.executescript('''INSERT OR IGNORE INTO articles SELECT l.id, page(l.wikidata), guide(l.wikidata), l.wikidata
                          FROM links l JOIN raw ON raw.id = l.id;
                        DROP TABLE raw; DROP TABLE links; VACUUM;''')
    linked = db.execute('SELECT count(*), count(page), count(guide) FROM articles').fetchone()
    db.close()
    print(f'{linked[0]} linked ({linked[1]} to Wikipedia, {linked[2]} to Wikivoyage), '
          f'{os.path.getsize(path) / 1e6:.0f} MB, {time.time() - began:.0f} s')


if __name__ == '__main__':
    main(sys.argv[1])
