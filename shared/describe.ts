import { bestPicture, type Photo, type PicturePage } from './pictures.js';
import { unsuitableWord } from './suitable.js';
import { openingOf } from './text.js';
import type { LatLon } from './types.js';
import * as wikipedia from './wikipedia.js';

/** What has to be known about a place before its article and its picture can be looked for. */
export interface Subject extends LatLon {
  name: string;
  region: string;
  country: string;
  kind: 'town' | 'area' | 'water';
  /** Page id of its article on the English Wikipedia, when that is known. */
  page?: number | null;
}

/** What Wikimedia has about a place itself. The words may be missing, and so may the photo. */
export interface Description {
  summary: string;
  summaryUrl: string;
  facts: string[];
  photo: Photo | null;
  /** The article that is about the place, not merely about something near it. */
  page?: number;
  wikidata?: string;
  /** False when a source did not answer, so that something better may still be found. */
  complete: boolean;
}

/** How far from a town the article that shares its name may place itself. */
const TOWN_KM = 40;

/** Finds the article about a place and a free photograph that shows it, in two to five requests. */
export async function describe(subject: Subject, get: wikipedia.Get, banned: ReadonlySet<string> = new Set()): Promise<Description> {
  const { name, region, country, kind } = subject;
  let complete = true;
  /** Notes when a source did not answer, and carries on without it. */
  const got = <T>(value: T | undefined): T | null => {
    if (value === undefined) complete = false;
    return value ?? null;
  };

  // The place's own article: by its known page or by its name. Failing both, the one about whatever is nearest.
  let article = subject.page ? got(await wikipedia.openingById(subject.page, get)) : null;
  if (!article && kind === 'town') {
    const titles = [region && region !== name ? `${name}, ${region}` : '', `${name}, ${country}`, name];
    article = got(await wikipedia.openingByName(titles, subject, TOWN_KM, get));
  }
  const own = article;
  if (!article && kind === 'town') article = got(await wikipedia.openingNear(subject, get));

  /** Photos that somebody has taken off the pages are never offered again. */
  const allowed = (pages: PicturePage[] | null) => (pages ?? []).filter((page) => !banned.has(page.imageinfo?.[0]?.descriptionurl ?? ''));

  const photo = async (): Promise<Photo | null> => {
    const names = [name, region];
    if (article) {
      const pages = allowed(got(await wikipedia.picturesIn(article.pageId, get)));
      const best = bestPicture(pages, names, { lead: article.lead, trusted: true, of: kind });
      if (best) return best;
    }
    if (kind === 'town') {
      const near = bestPicture(allowed(got(await wikipedia.picturesNear(subject, get))), names);
      if (near) return near;
    }
    const terms = `"${name}" ${kind === 'town' ? region || country : ''}`.trim();
    return bestPicture(allowed(got(await wikipedia.picturesNamed(terms, get))), [name], { of: kind });
  };

  const { summary, facts } = article ? openingOf(article.text, (sentence) => !unsuitableWord(sentence)) : { summary: '', facts: [] };
  const picture = await photo();
  return {
    summary,
    summaryUrl: summary ? article!.url : '',
    facts,
    photo: picture,
    page: own?.pageId,
    wikidata: own?.wikidata,
    complete,
  };
}
