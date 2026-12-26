# Where the places come from

The app answers "what is here?" from its own copy of the world, so no outside service is asked for a name.

| Command | What it does |
|---|---|
| `npm run dev` | Loads the committed sample into the local database if it is empty: every outline, and 16,865 towns |
| `npm run db:full` | Downloads and loads every populated place on Earth. Needs about 3 GB of disk and 10 minutes, once. **Writes 5.2 million rows** |
| `node data/load.mjs --full .data --sql .data/sql` | Writes the same rows as numbered `.sql` files for a remote database, and prints the command that sends them |
| `data/build.sh .data outlines` | Also cuts `data/world` again, for when Natural Earth changes |
| `node data/candidates.mjs .data` | Chooses and scores the sticker candidates again. About 200 requests to Wikimedia: 25 minutes, or 5 with `CONTACT` set |

Python 3 and Node are all it needs. Loading twice changes nothing.

## The files

| File | Holds |
|---|---|
| `world/outlines.tsv` | Seas, large lakes, regions and countries, cut into square tiles. One row answers one point |
| `world/areas.tsv` | A place for each outline, with its article and how it finds its time zone |
| `world/regions.tsv` | GeoNames' states and provinces, and which outline each one is |
| `world/towns.tsv`, `articles.tsv` | The sample of towns, and the articles about them |
| `world/candidates.tsv`, `aliases.tsv` | Places good enough to hide a sticker in, and every other name they go by |
| `left-out.tsv` | **Read this one.** Places that are never offered as a hiding place, and why |
| `points.txt` | 118 points around the world and what the tests expect there |

## Names and borders

Towns, regions and countries are named as GeoNames names them, and seas as Natural Earth names them. Where the two disagree about a border, the town's own entry in GeoNames wins, and the outline only answers where there is no town.

`server/places/naming.ts` lists the exceptions: disputed areas that are shown without a country (the Golan Heights, East Jerusalem, Aksai Chin, the Paracel Islands), and names that replace the ones in GeoNames (Uluru, Ulaanbaatar, Hargeisa). It is applied whenever a place is read, so a change there needs no new load. The rules at the top of `outlines.py` do the same for land that Natural Earth itself gives to nobody, such as the Spratly Islands, and those do need `data/build.sh` to be run again.

## Limits

- A point in the water within 3 km of a town counts as the town, because outlines are simplified to about 1 km.
- On land, the nearest place within 27 km answers, then within 50 km, then the region.
- The files are made from GeoNames data of the day they were downloaded. Run the full load again once or twice a year.
