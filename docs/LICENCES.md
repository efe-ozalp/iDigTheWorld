# Licences of everything bundled

What the repository and the built app contain that somebody else made, where it came from, and how sure we are. Checked on 25 December 2026. `src/data/credits.ts` holds the lines the credits page shows; keep the two in step.

"Verified" means the claim was checked against the source, not copied from an older note.

## Needs a decision before launch

Nobody has recorded where these eight files came from. Nothing in the files says who made them, apart from the clue in the last column. **Until each one is traced or replaced, treat it as not licensed.** The files have not been changed.

| File | Shows | Clue in the file |
|---|---|---|
| `public/objects/cuisine.png` | Teacup and saucer | None |
| `public/objects/culture.png` | Hands holding a globe | An empty picture-editor note (XMP Core 6.0) |
| `public/objects/history.png` | Old open book | None |
| `public/objects/land-biosphere.png` | Horse | None |
| `public/objects/water-biosphere.png` | Fish | Saved with Adobe Photoshop CS5 for Windows, so it probably came from elsewhere |
| `public/particles/dirt.png` | Soil | None |
| `public/particles/water.png` | Water drops | An empty picture-editor note (XMP Core 6.0) |
| `public/stickers/madison.png` | The Madison sticker | None. Described in `CLAUDE.md` as the team's own picture |

Whoever added them (commits `ffbc8aa`, `6395eed`, `ce0e54f` and `ca3a71a`, 14 and 15 November 2026) may still know. If the answer is a stock site, its licence has to be read: many forbid use as a stand-alone picture. If the answer is an AI image tool, write that down with the tool's name.

SHORTLIST

## Pictures with a known origin

| File | Origin | Licence | Evidence |
|---|---|---|---|
| `public/photos/indian-ocean.jpg` | [ISS006-E-44031](https://commons.wikimedia.org/wiki/File:ISS006-E-44031_-_View_of_the_Indian_Ocean.jpg), NASA | Public domain | Verified on the file's page |
| `public/photos/madison.jpg` | [Madison, Wisconsin skyline](https://commons.wikimedia.org/wiki/File:Madison,_Wisconsin_skyline.jpg), Wikideas1 | CC0 | Verified on the file's page |
| `public/photos/madrid.jpg` | [Madrid, Sky Bar 360º, vistas 19](https://commons.wikimedia.org/wiki/File:Madrid_-_Sky_Bar_360%C2%BA_(Hotel_Riu_Plaza_Espa%C3%B1a),_vistas_19.jpg), Zarateman | CC0 | Verified on the file's page |
| `public/photos/waihi-falls.jpg` | [Waihi Falls from lookout](https://commons.wikimedia.org/wiki/File:Waihi_Falls_from_lookout.jpg), Pseudopanax | Public domain | Verified on the file's page |
| `public/textures/earth-blue-marble.jpg` | NASA's Blue Marble Next Generation with topography and bathymetry, by way of the `three-globe` package | Public domain (NASA); the package is MIT | Verified: see below |
| `public/textures/earth-topology.png` | NASA's topography map made from SRTM and RAMP2 data, by way of the `three-globe` package | Public domain (NASA); the package is MIT | Verified: see below |
| `public/textures/earth-blue-marble.webp`, `earth-topology.webp` | The two files above, saved again in a smaller format for this app | The same | Made in this repository (pull request 5) |
| `public/favicon.svg` and every drawing in `src/components` (explorer, flag, passport, cutaway) | Drawn as code in this repository | Ours | The source is the drawing |

**Do the Earth textures really come from NASA? Yes.** Both files are byte for byte the ones in `three-globe` 2.45.6 (`example/img/`), which says nothing about where they came from. Compared with NASA's originals as kept on Wikimedia Commons:

- `earth-topology.png` matches [NASA's SRTM RAMP2 world map](https://commons.wikimedia.org/wiki/File:Srtm_ramp2.world.21600x10800.jpg) (correlation 0.994 over 131,072 points).
- `earth-blue-marble.jpg` has the same relief and the same sea floor as [Blue Marble Next Generation with topography and bathymetry](https://commons.wikimedia.org/wiki/File:Blue_Marble_Next_Generation_%2B_topography_%2B_bathymetry.jpg) (correlation 0.86 to 0.94), with different seasonal snow and greenery. NASA published one such picture for each month of 2004, and ours is another month. Which month was not established.

NASA asks to be credited and not to be shown as endorsing anything. The credits page does the first, and the app does not use NASA's logo.

## Data files

| File | Origin | Licence | Evidence |
|---|---|---|---|
| `data/world/towns.tsv`, `regions.tsv`, `aliases.tsv`; `server/places/countries.ts`; names and ids in `server/places/coast.json`, `areas.tsv` and `candidates.tsv` | [GeoNames](https://www.geonames.org/export/), cut down and rearranged | **CC BY 4.0. Credit is required** | The licence line in GeoNames' own `readme.txt` |
| `data/world/outlines.tsv`, `areas.tsv`; positions in `server/places/coast.json`; `src/data/marine.json`, `src/data/coast.json` | [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), simplified | Public domain | Its terms of use: "No permission is needed" |
| `data/world/articles.tsv`; Wikidata and page ids in the other files | [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) and Wikimedia's dumps | CC0 | Facts and identifiers only, no article text |
| `data/world/candidates.tsv` | Scores worked out by `data/candidates.mjs`; each photo's author, licence and file page | Each photo has its own free licence, in its row | Read from Commons on the date in the row, and checked again every few weeks by the job in `server/places/candidatesJob.ts` |
| `data/left-out.tsv`, `data/points.txt` | Written for this project | Ours | |

The data files are open under the licences above whatever licence the code gets. A full load of the gazetteer is GeoNames data as well.

## Text and photographs fetched while the app runs

- Text from Wikipedia and Wikivoyage is CC BY-SA 4.0. The source is linked beside it. Text the AI writes from it is not a copy, but each card names its sources anyway.
- Photographs come from Wikimedia Commons with the author, licence and file page. A photo is used only if its licence is on the list in `shared/pictures.ts`. "Non-commercial", "no derivatives", "fair use" and missing licences are refused, and so are files kept on a single Wikipedia rather than on Commons. A file whose licence asks for the author's name is refused when Commons gives none, and names are shown in full.

## Code in the built app

| Package | Licence |
|---|---|
| `react`, `react-dom` | MIT |
| `react-globe.gl`, `globe.gl`, `three-globe`, `three` | MIT |
| `tz-lookup` | CC0 |
| `@anthropic-ai/sdk` (server only) | Apache 2.0 |

Fonts are the visitor's own system fonts. None are bundled.

## Not verified

- The origin of the eight files at the top.
- The licence of the repository itself: there is no `LICENSE` file, so by default nobody else may reuse the code.
