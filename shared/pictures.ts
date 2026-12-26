/**
 * Which Wikimedia pictures may stand for a place, and how they are credited.
 * Shared by the server, which picks and stores them, and the browser, which
 * picks one itself only when the server has nothing yet.
 */

/** A photograph with the credit that must always be shown beside it. */
export interface Photo {
  url: string;
  /** Author and licence, e.g. "Photo: A. Author, CC BY-SA 4.0, via Wikimedia Commons." */
  credit: string;
  /** The photo's file page on Wikimedia Commons. */
  pageUrl: string;
}

/** Bundled, public domain: the last resort for an ocean landing. */
export const OCEAN_FALLBACK: Photo = {
  url: '/photos/indian-ocean.jpg',
  credit: 'Open ocean seen from the International Space Station. Photo: NASA, public domain, via Wikimedia Commons.',
  pageUrl: 'https://commons.wikimedia.org/wiki/File:ISS006-E-44031_-_View_of_the_Indian_Ocean.jpg',
};

export interface ImageInfo {
  thumburl?: string;
  url: string;
  descriptionurl: string;
  width: number;
  height: number;
  mime: string;
  extmetadata?: Record<string, { value?: unknown } | undefined>;
}

export interface PicturePage {
  title: string;
  imageinfo?: ImageInfo[];
}

/** What to ask the API for, so that everything needed below comes back. */
export const IMAGE_FIELDS =
  'prop=imageinfo&iiprop=url%7Csize%7Cmime%7Cextmetadata&iiurlwidth=1920&iiextmetadatafilter=Artist%7CLicenseShortName%7CImageDescription%7CNonFree%7CRestrictions&iiextmetadatalanguage=en';

const plain = (value: unknown) =>
  (typeof value === 'string' ? value : '')
    .replace(/<(style|script)[^>]*>.*?<\/\1>/gis, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&(nbsp|#160);/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const field = (info: ImageInfo, name: string) => plain(info.extmetadata?.[name]?.value);

/** File names that give away a map, flag, chart, scan or other non-view. */
const NOT_A_VIEW =
  /map|flag|locat|coat[_ ]of|emblem|seal[_ ]of|logo|icon|diagram|chart|graph|symbol|blason|wappen|orthographic|relief|topograph|bathymetr|\bcia\b|ortelius|mercator|atlas|carte|karte|mappa|maris|projection|visuali|modis|currents|gyre|monsoon|plates?[_ ]|portrait|earthquake|seismic|velocit|insar|sentinel|landsat|radar|infograph|scheme|poster|stamp|banknote|\bcoin|manuscript|newspaper|screenshot|census|population|election|\bplot\b/i;

/** The same giveaways in a file's description or author line, where only whole words are safe to match. */
const DESCRIBED_AS_NOT_A_VIEW =
  /\b(map|maps|chart|diagram|visuali[sz]ation|engraving|painting|painted|drawing|illustration|lithograph|figure|graph|plot|velocities|interferogram|satellite image|earthquakes?|portrait|close-?up|macro|logo|poster|scan|scanned)\b/i;

/** Places, plants and animals with an alarming name. They are taken out before the rest is read. */
const HARMLESS_NAMES = new RegExp(
  `\\b(${[
    'bloody[- ](bay|foreland|island|islands|brook|creek|pass|point|lane|marsh|bridge|cranesbill|crane.s-?bill|dock|nosed)',
    'naked[- ](mole|neck|necked|rump|rumped|face|faced|back|backed|tail|tailed|nose|nosed|throat|throated|seed|seeded|island|barley|carp|ladies|lady|coral)\\w*',
    '(upper|lower) slaughter|slaughter (beach|river|canyon|creek|county)|wounded knee|execution rocks?|murder (point|bay|island)|massacre (bay|rocks?|island|lake|canyon)',
    'dead (man|men|woman|women|indian)[\'’]?s (?!bod|corpse|remains)\\w+|gallows (hill|corner|point)|gibbet (hill|island)|sex (island|river)',
  ].join('|')})\\b`,
  'gi',
);

/** Pictures a children's page should not open with, however well they illustrate an article. */
const NOT_FOR_CHILDREN = new RegExp(
  `\\b(${[
    // The dead and the hurt. "Bodies of water", "the Dead Sea" and "a memorial to the victims" are fine.
    'corpses?|dead (body|bodies|man|men|woman|women|child|children|soldiers?|civilians?|people|person)|(body|bodies) of (?!water|christ|work)[^.]{0,40}(victims?|dead|killed|murdered|soldiers?|civilians?|children|protesters?|man|men|woman|women|people)',
    'victims?[’\']? (body|bodies|remains)|(murdered|killed|slain|shot|starved|starving|drowned) (man|men|woman|women|child|children|people|civilians?|soldiers?|protesters?|victims?|prisoners?)',
    'shot dead|(shot|stabbed|beaten|burned|burnt|stoned|starved|tortured|hacked) to death|(being|been|was|were|fatally) (shot|stabbed|hanged|beheaded|murdered|killed)|gunned down',
    'casualt(y|ies)|wounded|blood(y|ied|shed|stains?|stained)|pools? of blood|slaughter(s|ed|ing)?|severed|mutilat\\w*|decapitat\\w*|behead\\w*|autops(y|ies)|morgues?|cadavers?|suicides?|carcass(es)?|roadkill',
    // Killing people. "Hanging gardens", "hanging bridges" and "hanging valleys" are fine, and so is Lynchburg.
    'massacres?|execut(ed|ions?|ioner|ing)|lynch(ed|ing|ings)|mass graves?|genocide|atrocit(y|ies)|tortur(e|ed|es|ing)|murder(s|ed|ers?|ing)?|firing squads?',
    '(public|mass|execution by|death by) hangings?|hangings? of|hanged|hanging (square|tree|place|site|ground|men?|bod(y|ies))|gallows|gibbets?|guillotines?|electric chairs?',
    // Bodies on show, and the sex trade.
    'nudes?|naked|nudity|nudis[mt]s?|naturis[mt]s?|topless|bare-?breasted|erotic\\w*|sex|sexual|sex(y|-?shops?|-?workers?)|porn\\w*|prostitut\\w*|brothels?|strip ?(club|tease)\\w*|strippers?|red[- ]light district|escort girls?|lingerie|condoms',
    'heroin|cocaine|drug (addicts?|users?|use|abuse)|overdos\\w*|syringes?|swastikas?|human skulls?|nazi salutes?',
  ].join('|')})\\b`,
  'i',
);

/**
 * Astronaut photographs are tagged with the point below the spacecraft, so a
 * search by coordinates returns them for places they do not show.
 */
const FROM_ORBIT = /Earth Science and Remote Sensing|Johnson Space Center|^File:ISS[-\d]|^File:STS[-\d]|\bNASA\b|\bESA\b/i;

/** Words that mark a picture as a view of a place, not of a thing that happens to be there. */
const SCENIC =
  /view|panoram|skyline|landscape|street|town|village|city|lake|river|mountain|hill|valley|beach|coast|harbou?r|\bport\b|bridge|square|plaza|\bpark\b|forest|field|farm|road|church|mosque|temple|cathedral|castle|palace|tower|station|market|downtown|aerial|sunset|sunrise|countryside|canyon|desert|island|\bbay\b|waterfall|glacier|volcano|ruins|monument|courthouse|savanna|plain|plateau|steppe|dunes?|cliff|gorge|reef|lagoon|rainforest|jungle|pasture|vineyard|terrace|oasis|fjord|wetland|marsh|prairie|highway|rooftop|old town|centre|center|falls|creek|stream|pond|shore|\bsea\b|ocean|\bdam\b|cove|peak|ridge|summit|woods|grove|garden|meadow|trail|lookout|scenery|nature reserve|national park|iceberg|\bice\b|snow/i;

/** The same for a sea or a lake, whose articles are as full of ports, ships and people as of water. */
const WATER =
  /\b(seas?|oceans?|waves?|surf|swell|waters?|beach|coast(line)?|shores?|shoreline|reefs?|lagoon|icebergs?|sea ice|islands?|islets?|atoll|bay|cove|cliffs?|lakes?|fjord|sunset|sunrise|horizon)\b/i;
const NOT_WATER =
  /\b(port|harbou?r|docks?|ships?|vessels?|fleet|containers?|navy|naval|tanker|ferry|boats?|street|city|town|market|people|men|women|fishermen|station|hotel|airport|museum|fish(es)?|birds?|sharks?|whales?)\b/i;

/**
 * The licences a public app may show a picture under. Anything not on this list,
 * including no licence at all, counts as not free: "non-commercial", "no
 * derivatives" and "fair use" files are never shown and never stored.
 */
const FREE_LICENCE =
  /^(cc0( 1\.0)?|cc[ -]by([ -]sa)?([ -]\d(\.\d)?.*)?|public domain.*|pd([ -].*)?|no (known copyright )?restrictions|attribution([ -]share ?alike)?|copyrighted free use|gfdl( \d.*)?|gnu free documentation license.*|fal|free art license.*|ogl.*|open government licence.*|kogl type ?1|godl-india|mit|bsd.*|gpl.*|lgpl.*|apache.*|odbl.*)$/i;

const NOT_FREE = /\b(nc|nd)\b|non-?commercial|no ?deriv|fair use|non-?free/i;

export function licenceOf(info: ImageInfo): string | null {
  const licence = field(info, 'LicenseShortName');
  if (!licence || field(info, 'NonFree').toLowerCase() === 'true') return null;
  return FREE_LICENCE.test(licence) && !NOT_FREE.test(licence) ? licence : null;
}

/** Who made it, in full, or nothing when the file does not say. */
const authorOf = (info: ImageInfo) => field(info, 'Artist').replace(/^(unknown\s*(author|artist|photographer)?\s*)+$/i, '');

/** Licences that ask for no name. Under any other, a picture without its author's name may not be shown. */
const NEEDS_NO_AUTHOR = /^(cc0|public domain|pd\b|no )/i;

/** Large, wide, a JPEG, freely licensed, credited, and not a map, scan, artwork or close-up by its name, author or description. */
export function isUsable(page: PicturePage, info: ImageInfo): boolean {
  const shape = info.width / info.height;
  if (info.mime !== 'image/jpeg' || info.width < 1000 || shape < 1.15 || shape > 2.6) return false;
  // A file kept on a single Wikipedia instead of on Commons is often there because it is not free.
  if (!info.descriptionurl.startsWith('https://commons.wikimedia.org/') || !toPhoto(info)) return false;
  if (!isPossible(page.title)) return false;
  const described = `${field(info, 'Artist')} ${field(info, 'ImageDescription').slice(0, 300)}`;
  return !DESCRIBED_AS_NOT_A_VIEW.test(described) && !NOT_FOR_CHILDREN.test(`${page.title.replace(/_/g, ' ')} ${described}`.replace(HARMLESS_NAMES, ' '));
}

/** Whether a file is worth asking about at all, going by its name. */
export const isPossible = (title: string) => /\.jpe?g$/i.test(title) && !NOT_A_VIEW.test(title);

export function toPhoto(info: ImageInfo): Photo | null {
  const licence = licenceOf(info);
  if (!licence) return null;
  const author = authorOf(info);
  if (!author && !NEEDS_NO_AUTHOR.test(licence)) return null;
  return {
    // Without the campaign tags the API adds to every address.
    url: (info.thumburl ?? info.url).split('?')[0],
    credit: `Photo: ${author && `${author}, `}${licence.replace(/^public domain$/i, 'public domain')}, via Wikimedia Commons.`,
    pageUrl: info.descriptionurl,
  };
}

const sameFile = (a: string, b: string) => {
  const flat = (title: string) => title.replace(/^(File|Image):/i, '').replace(/_/g, ' ').toLowerCase();
  return flat(a) === flat(b);
};

/**
 * The best picture among those found.
 *
 * `trusted` pages come from the place's own article: they show it, so its lead
 * picture wins and the rest rank by how much they look like a view. Pictures
 * found by coordinates or by name can be of anything (a pair of hands, a dinner
 * plate), so there one only counts if it names the place or reads as a view.
 */
export function bestPicture(
  pages: readonly PicturePage[],
  names: readonly string[],
  { lead, trusted = false, of = 'town' }: { lead?: string; trusted?: boolean; of?: 'town' | 'area' | 'water' } = {},
): Photo | null {
  const lowered = names.filter(Boolean).map((n) => n.toLowerCase());
  const scored = pages
    .map((page) => {
      const info = page.imageinfo?.[0];
      if (!info || !isUsable(page, info)) return null;
      if (!trusted && FROM_ORBIT.test(`${page.title} ${field(info, 'Artist')}`)) return null;
      const text = `${page.title} ${field(info, 'ImageDescription').slice(0, 300)}`.toLowerCase();
      const isLead = !!lead && sameFile(page.title, lead);
      const named = lowered.some((n) => text.includes(n));
      const scenic = of === 'water' ? WATER.test(page.title.replace(/_/g, ' ')) && !NOT_WATER.test(text) : SCENIC.test(text);
      if (!isLead && !(of === 'town' ? named || scenic || trusted : scenic)) return null;
      return { info, score: (isLead ? 10 : 0) + (named ? 2 : 0) + (scenic ? (trusted ? 3 : 1) : 0), pixels: info.width * info.height };
    })
    .filter((hit): hit is NonNullable<typeof hit> => hit !== null)
    .sort((a, b) => b.score - a.score || b.pixels - a.pixels);
  return scored[0] ? toPhoto(scored[0].info) : null;
}
