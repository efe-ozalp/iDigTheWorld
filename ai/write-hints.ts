import type { SourceText } from '../server/modules.js';
import type { Hint } from '../shared/contracts.js';
import type { Place } from '../shared/types.js';
import { bannedFor, everydayWordsToAvoid, guessIsRight, leaksIn, type Banned } from './leaks.js';
import type { Supported } from './prompts/card-v1.js';
import type { HintCheck, HintDraft, HintGuess, HintSubject } from './prompts/hint-v1.js';
import { hintPrompt } from './prompts/index.js';
import { AiError } from './provider.js';
import { cleanSources, unsafeReason, type CleanSource } from './safety.js';
import type { Ask } from './spend.js';
import { numbersIn, sentencesOf, tidy, words } from './text.js';
import { sourceOfQuote } from './write.js';

/**
 * Writes the four hints for a place, and lets them through only when they are
 * true, safe and give nothing away. Needs no database, so the evaluation can
 * run the same code.
 *
 * The place is SECRET. Nothing in this file may log, throw or return its name,
 * its id or a hint's text; an error says only that it did not work out.
 */

/** No safe set could be written for this place. Another place may do better. */
export class HintError extends Error {
  constructor(reason: string) {
    super(`No safe set of hints could be written: ${reason}`);
    this.name = 'HintError';
  }
}

export type HintSet = [Hint, Hint, Hint, Hint];

/** How often a set may be written anew. */
const ROUNDS = 3;
/** Nobody is waiting for this, so the model may take its time. */
const TIMEOUT_MS = 60_000;

export interface AntipodeFacts {
  /** For the writer, in plain words. */
  facts: string;
  /** A plain hint that is true by construction, for when the writer's own will not do. */
  plain: string;
  /** Names of which at least one must be in the hint, so that it is of use. */
  anchors: string[];
}

function readJson<T>(text: string): Partial<T> {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === 'object' ? (value as Partial<T>) : {};
  } catch {
    return {};
  }
}

const supported = (value: Partial<Supported> | undefined): Supported => ({
  text: tidy(typeof value?.text === 'string' ? value.text : ''),
  quote: tidy(typeof value?.quote === 'string' ? value.quote : ''),
  source: typeof value?.source === 'number' ? value.source : 0,
});

/** Whether a ten-year-old can get through it: short, and in sentences that are not too long. */
export function isReadable(text: string): boolean {
  const count = words(text).split(' ').length;
  const sentences = sentencesOf(text);
  return count >= 8 && count <= 50 && sentences.length <= 4 && sentences.every((s) => words(s).split(' ').length <= 28);
}

/** What is wrong with one hint, apart from whether it is true. */
export function hintProblems(text: string, banned: Banned): string[] {
  const problems: string[] = [];
  const leaks = leaksIn(text, banned);
  if (leaks.length > 0) problems.push(`it gives the place away with: ${leaks.join(', ')}`);
  const unsafe = unsafeReason(text);
  if (unsafe) problems.push(unsafe);
  if (!isReadable(text)) problems.push('it must be one or two short, simple sentences');
  return problems;
}

type Kind = 'region' | 'culture' | 'giveaway';
const KINDS: readonly Kind[] = ['region', 'culture', 'giveaway'];

interface Reviewed {
  problems: string[];
  texts: Record<Kind | 'antipode', string>;
}

/** Everything that can be decided without a model. */
export function reviewHints(
  draft: Partial<HintDraft>,
  banned: Banned,
  sources: readonly CleanSource[],
  start: AntipodeFacts,
): Reviewed {
  const problems: string[] = [];
  const texts = { region: '', culture: '', giveaway: '', antipode: '' };
  const numbers = new Set(sources.flatMap((s) => numbersIn(s.body)));
  for (const kind of KINDS) {
    const hint = supported(draft[kind]);
    texts[kind] = hint.text;
    problems.push(...hintProblems(hint.text, banned).map((problem) => `"${kind}": ${problem}.`));
    if (!sourceOfQuote(hint, sources)) problems.push(`"${kind}": its quote is not in the sources.`);
    const invented = numbersIn(hint.text).filter((n) => !numbers.has(n));
    if (invented.length > 0) problems.push(`"${kind}": the sources do not give the number ${invented.join(', ')}.`);
  }
  if (new Set(KINDS.map((kind) => words(texts[kind]))).size < KINDS.length) problems.push('Two of the hints are the same.');

  // The fourth can always be put plainly, so a poor one is replaced and not sent back.
  const antipodeText = tidy(typeof draft.antipode === 'string' ? draft.antipode : '');
  const known = new Set(numbersIn(start.facts));
  const useful = start.anchors.some((name) => ` ${words(antipodeText)} `.includes(` ${words(name)} `));
  const sound = useful && numbersIn(antipodeText).every((n) => known.has(n)) && hintProblems(antipodeText, banned).length === 0;
  texts.antipode = sound ? antipodeText : start.plain;
  if (!sound && leaksIn(start.plain, banned).length > 0) problems.push('"antipode": it gives the place away.');
  return { problems, texts };
}

/** Writes, checks and tests a set with whatever models it is given. Used by the server and by the evaluation. */
export async function writeHints(
  place: Place,
  texts: readonly SourceText[],
  start: AntipodeFacts,
  ask: Ask,
  timeoutMs = TIMEOUT_MS,
): Promise<HintSet> {
  const sources = cleanSources(texts);
  if (sources.length === 0) throw new HintError('there are no sources');
  const banned = bannedFor(place, texts);
  const subject: HintSubject = {
    name: [place.name, place.region, place.country].filter(Boolean).join(', '),
    isOcean: place.isOcean,
    banned: [...banned.anywhere, ...banned.asWord, ...banned.exact, ...everydayWordsToAvoid(banned)],
    antipodeFacts: start.facts,
  };
  const { write, check, guess } = hintPrompt;

  let problems: string[] = [];
  for (let round = 1; round <= ROUNDS; round++) {
    try {
      const { system, schema, maxTokens, effort } = write;
      const answer = await ask('hint', { system, schema, maxTokens, effort, timeoutMs, user: write.user(subject, sources, problems) });
      const draft = readJson<HintDraft>(answer.text);
      if (draft.enough === false) throw new HintError('the sources do not say enough');

      const review = reviewHints(draft, banned, sources, start);
      problems = review.problems;
      if (problems.length > 0) continue;

      // The two tests do not depend on each other.
      const [checked, guessed] = await Promise.all([
        ask('hint', {
          system: check.system,
          schema: check.schema,
          maxTokens: check.maxTokens,
          effort: check.effort,
          timeoutMs,
          user: check.user(
            [...sources, { ...sources[0], number: sources.length + 1, title: 'Where to start digging', body: start.facts }],
            (['region', 'culture', 'giveaway', 'antipode'] as const).map((id) => ({ id, text: review.texts[id] })),
          ),
        }),
        ask('hint', {
          system: guess.system,
          schema: guess.schema,
          maxTokens: guess.maxTokens,
          effort: guess.effort,
          timeoutMs,
          user: guess.user(review.texts.region),
        }),
      ]);
      problems = [
        ...checkProblems(readJson<HintCheck>(checked.text)),
        ...guessProblems(readJson<HintGuess>(guessed.text), place),
      ];
      if (problems.length === 0) {
        const { region, culture, giveaway, antipode } = review.texts;
        return [
          { level: 1, kind: 'region', text: region },
          { level: 2, kind: 'culture', text: culture },
          { level: 3, kind: 'giveaway', text: giveaway },
          { level: 4, kind: 'antipode', text: antipode },
        ];
      }
    } catch (err) {
      // A refusal or a cut-off answer is about this set. Anything else is about the service, and is the caller's to retry.
      if (!(err instanceof AiError && (err.kind === 'refusal' || err.kind === 'unusable'))) throw err;
      problems = ['The answer was cut short or could not be given.'];
    }
  }
  throw new HintError(`${ROUNDS} attempts failed the checks`);
}

export function checkProblems(check: Partial<HintCheck>): string[] {
  const claims = Array.isArray(check.claims) ? check.claims : [];
  const problems = [...KINDS, 'antipode'].flatMap((id) => {
    const verdict = claims.find((claim) => claim?.id === id);
    return verdict?.supported === true ? [] : [`"${id}": the sources do not support it. ${tidy(String(verdict?.problem ?? '')).slice(0, 200)}`];
  });
  if (check.each_narrower !== true) problems.push('Each hint must narrow the search more than the one before it.');
  if (check.suitable_for_children !== true) problems.push(`They do not suit children. ${tidy(String(check.concern ?? '')).slice(0, 200)}`);
  return problems;
}

export function guessProblems(guess: Partial<HintGuess>, place: Place): string[] {
  const guesses = Array.isArray(guess.guesses) ? guess.guesses.filter((g) => typeof g === 'string') : null;
  if (!guesses || guesses.length === 0) return ['"region": it could not be tested.'];
  return guesses.slice(0, 3).some((g) => guessIsRight(g, place))
    ? ['"region": the place can be guessed from this hint alone. Make it fit many more places.']
    : [];
}
