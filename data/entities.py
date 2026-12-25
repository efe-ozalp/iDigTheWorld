"""
Looks up the English Wikipedia and Wikivoyage articles of every sea, lake,
region and country in the Natural Earth layers, by the Wikidata id they carry.

  python3 data/entities.py <work folder>

Writes <work>/entities.json. About 35 requests, four minutes the first time.
"""
import json
import sys

import shapefile
from wikimedia import Wikimedia

LAYERS = ('ne_10m_geography_marine_polys', 'ne_10m_lakes', 'ne_10m_admin_1_states_provinces', 'ne_10m_admin_0_map_units')
BATCH = 150


def main(work):
    ids = set()
    for layer in LAYERS:
        for row in shapefile.records(f'{work}/ne/{layer}/{layer}.dbf'):
            if row.get('wikidataid', '').startswith('Q'):
                ids.add(row['wikidataid'])
    ids, wiki, out = sorted(ids), Wikimedia(work), {}
    for at in range(0, len(ids), BATCH):
        for row in wiki.sparql('''SELECT ?item ?label ?title ?guide WHERE {
              VALUES ?item { %s }
              OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label) = "en") }
              OPTIONAL { ?a schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title }
              OPTIONAL { ?b schema:about ?item; schema:isPartOf <https://en.wikivoyage.org/>; schema:name ?guide }
            }''' % ' '.join(f'wd:{q}' for q in ids[at:at + BATCH])):
            out[row['item'].rsplit('/', 1)[1]] = {k: row.get(k, '') for k in ('label', 'title', 'guide')}
    with open(f'{work}/entities.json', 'w', encoding='utf8') as f:
        json.dump(out, f, ensure_ascii=False, indent=0, sort_keys=True)
    print(f'{len(out)} of {len(ids)} items, {sum(bool(e["title"]) for e in out.values())} with an article, {wiki.asked} requests')


if __name__ == '__main__':
    main(sys.argv[1])
