-- Towns the app itself names, in the sample digs of src/data/mock.ts. They must be in the
-- places table before anyone has been there, so that their cards can be asked for. Each is
-- found by its square in the gazetteer (see server/places/gazetteer.ts) and its GeoNames id.
INSERT INTO places (place_id, name, region, country, cc, is_ocean, lat, lon, tz, clock, area, wikidata, page, guide)
SELECT 'gn:' || g.id, g.name, coalesce(r.name, ''), c.name, g.cc, 0, g.lat, g.lon, g.tz, 'own',
       coalesce(nullif(r.area, ''), 'land:' || g.cc), a.wikidata, a.page, a.guide
  FROM (SELECT 750945 AS cell, 3117735 AS id        -- Madrid
        UNION ALL SELECT 286545, 2179573            -- Weber
        UNION ALL SELECT 766442, 5261457) known     -- Madison
  JOIN gazetteer g ON g.cell = known.cell AND g.id = known.id
  JOIN places c ON c.place_id = 'land:' || g.cc
  LEFT JOIN regions r ON r.code = g.cc || '.' || g.admin1
  LEFT JOIN articles a ON a.id = g.id
 WHERE true
    ON CONFLICT (place_id) DO NOTHING;
