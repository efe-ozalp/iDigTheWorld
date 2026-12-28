import { hints as writtenHints, STAND_INS } from '../../ai/hints.js';
import { sticker as rules } from '../../config/sticker.js';
import type { Day, Hint } from '../../shared/contracts.js';
import { TOPICS } from '../../shared/types.js';
import { candidates } from '../candidates.js';
import { addDays, dayOf } from '../http.js';
import { log } from '../log.js';
import type { Candidate, CandidateModule, Ctx, HintModule, PlaceModule, SourceText } from '../modules.js';
import { places } from '../places.js';
import { randomId } from '../secrets.js';
import { deleteArt, drawArt } from './artwork.js';
import { choosePlace, secureRandom, type Choice } from './pick.js';
import { dropDraft, finishDay, readyDays, readyPick, takeDay, usedAround } from './picks.js';
import { plainHints, whereToStart } from './plainHints.js';

/** What a pick is made from. Tests put their own places and hints here. */
export interface Suppliers {
  candidates: CandidateModule;
  places: PlaceModule;
  hints: HintModule;
}
const REAL: Suppliers = { candidates, places, hints: writtenHints };

/** Each try may cost a paid call to the model, so a run gives up on a day after this many. */
const MAX_TRIES = 5;

/**
 * Cloudflare stops a job after 15 minutes. One place gets a few of them, and
 * no new one is started late, so there is always time left for the last resort.
 */
const TRY_MS = 4 * 60_000;
const WRITING_MS = 8 * 60_000;

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Too slow')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * For every place whose texts are read to write hints, this many others are
 * read too, in a shuffled order. Reading a place stores it, which makes later
 * lookups there faster. Without company, the day's place would be the one spot
 * on Earth that answers quickly although nobody has been there.
 */
const DECOYS = 4;

function shuffled<T>(items: readonly T[]): T[] {
  const left = [...items];
  return items.map(() => left.splice(Math.floor(secureRandom() * left.length), 1)[0]);
}

/** Everything stored to write from about one place, each text once. */
async function readSources(target: Candidate, from: PlaceModule, ctx: Ctx): Promise<SourceText[]> {
  const topics = target.isOcean ? ['biosphere'] : TOPICS;
  const found = new Map<string, SourceText>();
  for (const path of [[], ...topics.map((topic) => [topic])]) {
    for (const source of await from.sources(target.placeId, path, ctx)) {
      const key = `${source.url}|${source.body.slice(0, 80)}`;
      if (!found.has(key)) found.set(key, source);
    }
  }
  return [...found.values()];
}

/** Does some reading for the chosen place, and the same for its company. Answers with what it said about the chosen one. */
async function amongDecoys<T>(target: Candidate, all: readonly Candidate[], read: (place: Candidate) => Promise<T>): Promise<T> {
  const others = shuffled(all.filter((place) => place.placeId !== target.placeId && place.isOcean === target.isOcean)).slice(0, DECOYS);
  let answer: { is: T } | undefined;
  for (const place of shuffled([target, ...others])) {
    if (place === target) answer = { is: await read(target) };
    else await read(place).catch(() => {});
  }
  return answer!.is;
}

/** Plain hints look up where to dig from, which is stored like any other lookup, so it gets company too. */
async function plainHintsFor(target: Candidate, all: readonly Candidate[], from: PlaceModule, ctx: Ctx): Promise<readonly Hint[]> {
  return plainHints(target, await amongDecoys(target, all, (place) => whereToStart(place, from, ctx)));
}

/** These hints will not do, or this place cannot have any. Another place may do better. */
class PlaceProblem extends Error {
  override name = 'PlaceProblem';
}

/**
 * Whether hints failed because of the place they were about. The writer says
 * so with a HintError, or passes on that the model declined or lost the thread.
 * Anything else (no budget, no network, a missing setting, a database that does
 * not answer, no reply in time) would go wrong for every other place as well.
 */
function isAboutThePlace(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'AiError') return ['refusal', 'unusable'].includes((error as Error & { kind?: string }).kind ?? '');
  return error instanceof PlaceProblem || error.name === 'HintError';
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * A second look at hints that have already passed the writer's own, stricter
 * check. Whatever goes wrong there, the three names that would end the hunt
 * are never printed.
 */
function assertSafe(hints: readonly Hint[], forbidden: readonly (string | undefined)[]): void {
  if (hints.length !== 4 || hints.some((hint, i) => hint.level !== i + 1 || !hint.text.trim())) throw new PlaceProblem('Incomplete hints');
  const text = plain(hints.map((hint) => hint.text).join('\n'));
  if (forbidden.some((name) => name && plain(name).length > 2 && text.includes(plain(name)))) throw new PlaceProblem('Unsafe hints');
}

/** The four hints for a place. Throws when no safe set can be had. */
async function hintsFor(target: Candidate, all: readonly Candidate[], from: Suppliers, ctx: Ctx): Promise<readonly Hint[]> {
  const place = await from.places.byId(target.placeId, ctx);
  if (!place) throw new PlaceProblem('Unknown place');
  const sources = await amongDecoys(target, all, (one) => readSources(one, from.places, ctx));
  const hints = await from.hints.write(place, sources, ctx);
  assertSafe(hints, [target.name, place.name, place.region, target.country]);
  return hints;
}

export interface Prepared {
  choice: Choice;
  hints: readonly Hint[];
  why: Record<string, unknown>;
  /** The writer could not be used at all, so there is no point in asking it about another day. */
  writerDown: boolean;
}

/**
 * When to make do with plain hints: never; only when the writer cannot be used
 * at all; or also when it had nothing safe to say about any of the places tried.
 */
export type MakeDo = 'never' | 'writer-down' | 'always';

const explain = ({ candidate, relaxed, pool }: Choice, hints: 'written' | 'plain', tries: number) => ({
  relaxed,
  pool,
  quality: candidate.quality,
  continent: candidate.continent,
  subregion: candidate.subregion,
  hints,
  tries,
});

/**
 * Chooses a place for a day and gets its hints, starting no new try after
 * `stopAt`. `reserve` is called once per place tried, before the slow part,
 * and says whether to go on with it; `release` gives the day back when the
 * hints fail.
 */
export async function prepare(
  day: Day,
  all: readonly Candidate[],
  makeDo: MakeDo,
  from: Suppliers,
  ctx: Ctx,
  stopAt: number,
  reserve: (choice: Choice) => Promise<'mine' | 'again' | 'stop'> = async () => 'mine',
  release: () => Promise<void> = async () => {},
): Promise<Prepared | null> {
  const tried = new Set<string>();
  const next = async (left: ReadonlySet<string>) => choosePlace(day, all, await usedAround(day, ctx), { tried: left });

  for (let tries = 1; tries <= MAX_TRIES && Date.now() < stopAt; tries++) {
    const choice = await next(tried);
    if (!choice) break;
    const turn = await reserve(choice);
    if (turn === 'stop') return null;
    if (turn === 'again') continue;
    try {
      const hints = await within(hintsFor(choice.candidate, all, from, ctx), TRY_MS);
      return { choice, hints, why: explain(choice, 'written', tries), writerDown: false };
    } catch (error) {
      if (isAboutThePlace(error)) {
        log.warn('daily.hints_failed', { error });
        tried.add(choice.candidate.placeId);
        await release();
        continue;
      }
      log.error('daily.writer_down', { error });
      if (makeDo === 'never') {
        await release();
        return null;
      }
      return { choice, hints: await plainHintsFor(choice.candidate, all, from.places, ctx), why: explain(choice, 'plain', tries), writerDown: true };
    }
  }
  if (makeDo !== 'always') return null;

  // Nobody could write hints, and the day is about to begin or already has.
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    const choice = await next(new Set());
    if (!choice) return null;
    const turn = await reserve(choice);
    if (turn === 'stop') return null;
    if (turn === 'again') continue;
    return { choice, hints: await plainHintsFor(choice.candidate, all, from.places, ctx), why: explain(choice, 'plain', MAX_TRIES + tries), writerDown: false };
  }
  return null;
}

interface Filled {
  /** False when the day still has no sticker and nobody else is working on it. */
  ok: boolean;
  /** Something every day needs is not working, so the rest of the run is called off. */
  callOff: boolean;
}

/** Fills one day, until `stopAt` if its hints will not come. */
async function fillDay(day: Day, all: readonly Candidate[], makeDo: MakeDo, from: Suppliers, ctx: Ctx, stopAt: number): Promise<Filled> {
  let artId = '';
  let othersTurn = false;
  const release = () => dropDraft(day, artId, ctx);

  try {
    const prepared = await prepare(
      day,
      all,
      makeDo,
      from,
      ctx,
      stopAt,
      async (choice) => {
        artId = randomId(16);
        if (await takeDay(day, choice, artId, ctx)) return 'mine';
        // Either another copy of this job has the day, or it has just used this place or region nearby.
        othersTurn = (await ctx.env.GAME.prepare('SELECT 1 FROM daily WHERE day = ?1').bind(day).first()) !== null;
        return othersTurn ? 'stop' : 'again';
      },
      release,
    );
    if (!prepared) return { ok: othersTurn, callOff: false };

    await drawArt(artId, day, prepared.choice.candidate, from.places, ctx);
    // If not, this copy was so slow that its draft was handed to another.
    if (!(await finishDay(day, artId, prepared.hints, prepared.why, ctx))) await deleteArt(artId, ctx);
    return { ok: true, callOff: prepared.writerDown };
  } catch (error) {
    // The database or the picture store. Trying the next day would pay for hints that cannot be kept.
    log.error('daily.pick_failed', { error });
    await release().catch(() => {});
    return { ok: false, callOff: true };
  }
}

/** Fills whichever of these days have no sticker, soonest first. Returns how many are still empty. */
async function fillDays(days: readonly Day[], makeDo: (day: Day) => MakeDo, from: Suppliers, ctx: Ctx): Promise<number> {
  const ready = await readyDays(days[0], days.at(-1)!, ctx);
  const missing = days.filter((day) => !ready.has(day));
  if (missing.length === 0) return 0;

  const all = await from.candidates.list(ctx);
  const stopAt = Date.now() + WRITING_MS;
  let empty = 0;
  // One after another: each pick has to know the ones before it.
  for (const [i, day] of missing.entries()) {
    const { ok, callOff } = await fillDay(day, all, makeDo(day), from, ctx, stopAt);
    if (!ok) empty += 1;
    if (callOff) return empty + missing.length - i - 1;
  }
  return empty;
}

/**
 * The 12:00 job: today, if it was somehow left empty, and the next days in the
 * reserve. A day no safe hints could be written for is left for the next run,
 * while there is time. When the writer cannot be used at all, the day being
 * filled gets plain hints and the run stops there.
 */
export async function fillReserve(ctx: Ctx, from: Suppliers = REAL): Promise<void> {
  const today = dayOf(ctx.now());
  const days = Array.from({ length: rules.reserveDays + 1 }, (_, i) => addDays(today, i));
  const empty = await fillDays(days, (day) => (day === today ? 'always' : 'writer-down'), from, ctx);
  if (empty > 0) log.warn('daily.reserve_short', { count: empty });
}

/** The 23:00 job: tomorrow must be ready. If it is not, this says so in the log, and tries everything. */
export async function checkTomorrow(ctx: Ctx, from: Suppliers = REAL): Promise<void> {
  const today = dayOf(ctx.now());
  const tomorrow = addDays(today, 1);
  if (await readyPick(tomorrow, ctx)) return;
  log.error('daily.tomorrow_missing');
  await fillDays([tomorrow], () => 'always', from, ctx);
  if (!(await readyPick(tomorrow, ctx))) throw new Error('Tomorrow has no sticker');
  log.info('daily.tomorrow_rescued');
}

/**
 * The 00:05 job, in case the check at 23:00 could not save the day: a sticker
 * that comes a few minutes late is better than none until noon. Digs already
 * under way are not disturbed. One that surfaces after this is measured from
 * the new sticker, and one that surfaced before keeps the answer it was given.
 */
export async function rescueToday(ctx: Ctx, from: Suppliers = REAL): Promise<void> {
  const today = dayOf(ctx.now());
  if (await readyPick(today, ctx)) return;
  log.error('daily.today_missing');
  await fillDays([today], () => 'always', from, ctx);
  if (!(await readyPick(today, ctx))) throw new Error('Today has no sticker');
  log.info('daily.today_rescued');
}

/**
 * On a developer's machine only: gives an empty database a sticker for today,
 * and one for yesterday so that the answer has something to show. The hints are
 * always stand-ins: real ones take minutes and cost money every day.
 */
export async function fillForDevelopment(ctx: Ctx): Promise<void> {
  if (ctx.env.ENVIRONMENT !== 'development') return;
  const today = dayOf(ctx.now());
  // One call each, so that trouble with one day never costs the other its sticker.
  for (const day of [addDays(today, -1), today]) await fillDays([day], () => 'always', { ...REAL, hints: { write: async () => STAND_INS } }, ctx);
  // The page asks twice in quick succession. The second request waits for the first one's pick.
  for (let i = 0; i < 20 && !(await readyPick(today, ctx)); i++) await new Promise((resolve) => setTimeout(resolve, 250));
}
