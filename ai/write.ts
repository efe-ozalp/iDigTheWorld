import type { SourceText } from '../server/modules.js';
import { MAX_TOPIC_DEPTH, TOPICS, type TopicCard } from '../shared/types.js';
import { countryForms } from './countries.js';
import { cardPrompt } from './prompts/index.js';
import type { CardDraft, CardSubject, CheckResult, Claim, Supported } from './prompts/card-v1.js';
import { AiError } from './provider.js';
import { cleanSources, unsafeReason, type CleanSource } from './safety.js';
import type { Ask } from './spend.js';
import { comparable, namesIn, numbersIn, tidy, words } from './text.js';

/**
 * Writes one card from its sources, and lets it through only when every claim
 * holds up: first in code, against the quotes the writer gave, and then by a
 * second model that sees only the claims and the sources.
 */

export type CardBody = Pick<TopicCard, 'title' | 'hook' | 'facts' | 'subtopics'>;

export type Written =
  | {
      ok: true;
      body: CardBody;
      /** The sources that were quoted, best first. */
      sources: CleanSource[];
      evidence: Supported[];
    }
  | { ok: false; reason: 'unsupported' | 'no_source'; problems: string[] };

/** A card is written at most twice. */
const ATTEMPTS = 2;
/** Starting a call with less time than this left would only waste it. */
const MIN_CALL_MS = 3000;

const bounded = (text: string, min: number, max: number) => text.length >= min && text.length <= max;

/** Reads JSON that a schema should already have shaped. Null when it is not the shape after all. */
function read<T>(text: string, isValid: (value: T) => boolean): T | null {
  try {
    const value = JSON.parse(text) as T;
    return value && typeof value === 'object' && isValid(value) ? value : null;
  } catch {
    return null;
  }
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isSupported = (value: Supported | undefined): value is Supported =>
  !!value && isText(value.text) && isText(value.quote) && Number.isInteger(value.source);

export const readDraft = (text: string): CardDraft | null => {
  const draft = read<CardDraft>(
    text,
    (d) =>
      typeof d.enough === 'boolean' &&
      isText(d.title) &&
      isSupported(d.hook) &&
      Array.isArray(d.facts) &&
      d.facts.every(isSupported) &&
      Array.isArray(d.subtopics) &&
      d.subtopics.every(isText),
  );
  if (!draft) return null;
  const clean = ({ text, source, quote }: Supported) => ({ text: tidy(text), source, quote: tidy(quote) });
  return {
    enough: draft.enough,
    title: tidy(draft.title).replace(/\.$/, ''),
    hook: clean(draft.hook),
    facts: draft.facts.map(clean),
    subtopics: draft.subtopics.map(tidy),
  };
};

export const readCheck = (text: string): CheckResult | null =>
  read<CheckResult>(
    text,
    (c) =>
      Array.isArray(c.claims) &&
      c.claims.every((claim) => isText(claim?.id) && typeof claim.supported === 'boolean' && isText(claim.problem)) &&
      typeof c.suitable_for_children === 'boolean' &&
      isText(c.concern),
  );

/** The source a quote is copied from: the one named, or another when only the number is wrong. Null when nobody said it. */
export function sourceOfQuote({ source, quote }: Supported, sources: readonly CleanSource[]): CleanSource | null {
  const wanted = comparable(quote).replace(/^["'.… ]+|["'.… ]+$/g, '');
  // A quote of a word or two would be found by chance.
  if (wanted.split(' ').length < 4 && wanted.length < 24) return null;
  const holds = (s: CleanSource) => comparable(s.body.replace(/\n/g, ' ')).includes(wanted);
  const named = sources.find((s) => s.number === source);
  return named && holds(named) ? named : (sources.find(holds) ?? null);
}

/** Words that need no source: directions, and names every child knows. */
const COMMON_NAMES = new Set(
  'north south east west northern southern eastern western northeast northwest southeast southwest hemisphere earth sun moon today'.split(' '),
);

/** Whether a name in a claim is one the sources use, in this or a closely related form. */
function nameIsKnown(name: string, known: ReadonlySet<string>): boolean {
  return words(name)
    .split(' ')
    .every((word) => {
      if (word.length < 2 || COMMON_NAMES.has(word) || known.has(word)) return true;
      // "Andes" and "Andean", "Incas" and "Inca".
      const stem = word.slice(0, Math.max(4, word.length - 3));
      if (word.length >= 4 && [...known].some((other) => other.startsWith(stem))) return true;
      // "Spanish" where the source says "Spain".
      return countryForms(word).some((form) => words(form).split(' ').every((part) => known.has(part)));
    });
}

/** What a reader could check for themselves: numbers and names that no source holds. */
export function inventedDetails(text: string, subject: CardSubject, sources: readonly CleanSource[]): string[] {
  const all = sources.map((s) => `${s.title}\n${s.body}`).join('\n');
  const numbers = new Set(numbersIn(all));
  const known = new Set(
    words([all, subject.placeName, subject.region, subject.country, ...subject.topicPath].join(' ')).split(' '),
  );
  return [
    ...numbersIn(text)
      .filter((n) => !numbers.has(n))
      .map((n) => `the number ${n}`),
    ...namesIn(text)
      .filter((name) => !nameIsKnown(name, known))
      .map((name) => `the name "${name}"`),
  ];
}

const GENERIC = new Set(['food', 'people', 'nature', 'animals', 'plants', 'climate', 'geography', 'economy', 'traditions', ...TOPICS]);

/** The sub-topics worth offering: short, new, and named in the sources, so there is something to write their card from. */
export function usableSubtopics(offered: readonly string[], subject: CardSubject, sources: readonly CleanSource[]): string[] {
  const all = ` ${words(sources.map((s) => `${s.title}\n${s.body}`).join('\n'))} `;
  const taken = new Set([...subject.topicPath, subject.placeName].map(words));
  const usable: string[] = [];
  for (const raw of offered) {
    const name = tidy(raw).replace(/[.,;:]+$/, '');
    const key = words(name);
    const count = key.split(' ').length;
    if (!key || !bounded(name, 3, 48) || count > 5 || taken.has(key) || GENERIC.has(key)) continue;
    if (unsafeReason(name) || /[>\u001f]/.test(name)) continue;
    if (!all.includes(` ${key} `) && !all.includes(` ${key}s `) && !all.includes(` ${key.replace(/s$/, '')} `)) continue;
    taken.add(key);
    usable.push(name);
  }
  return usable.slice(0, 3);
}

/** Checks a draft without any model. An empty list of problems means it may go to the second check. */
export function reviewDraft(
  draft: CardDraft,
  subject: CardSubject,
  sources: readonly CleanSource[],
): { problems: string[]; body: CardBody; cited: CleanSource[]; evidence: Supported[] } {
  const problems: string[] = [];
  const claims = [{ name: 'The introduction', ...draft.hook }, ...draft.facts.map((fact, i) => ({ name: `Fact ${i + 1}`, ...fact }))];

  if (draft.facts.length !== 3) problems.push(`There must be exactly 3 facts, not ${draft.facts.length}.`);
  if (!bounded(draft.title, 2, 80)) problems.push('The title must be 1 to 8 words.');
  const titleUnsafe = unsafeReason(draft.title);
  if (titleUnsafe) problems.push(`The title cannot be used: ${titleUnsafe}.`);

  const cited: CleanSource[] = [];
  const evidence: Supported[] = [];
  for (const claim of claims) {
    if (!bounded(claim.text, 40, 480)) problems.push(`${claim.name} must be one to three full sentences.`);
    const unsafe = unsafeReason(claim.text);
    if (unsafe) problems.push(`${claim.name} cannot be used: ${unsafe}.`);

    const source = sourceOfQuote(claim, sources);
    if (!source) {
      problems.push(`The quote for ${claim.name.toLowerCase()} is not in the sources, or is too short.`);
    } else {
      evidence.push({ text: claim.text, source: source.number, quote: claim.quote });
      if (!cited.includes(source)) cited.push(source);
    }
    const invented = inventedDetails(claim.text, subject, sources);
    if (invented.length > 0) problems.push(`${claim.name} has details the sources do not give: ${invented.join(', ')}.`);
  }
  if (new Set(claims.map((claim) => words(claim.text))).size < claims.length) problems.push('Two of the texts are the same.');

  const depth = subject.topicPath.length;
  const offered = depth >= MAX_TOPIC_DEPTH ? [] : usableSubtopics(draft.subtopics, subject, sources);
  // Deep down a trail may end early, in bedrock. Near the surface there must be somewhere to go.
  if (offered.length < 2 && depth < 3) problems.push('It needs 2 or 3 sub-topics, each named in the sources in the same words.');

  const [first, second, third] = draft.facts.map((fact) => fact.text);
  const body: CardBody = {
    title: draft.title,
    hook: draft.hook.text,
    facts: [first ?? '', second ?? '', third ?? ''],
    subtopics: offered.length >= 2 ? offered : [],
  };
  return { problems, body, cited: cited.sort((a, b) => a.number - b.number), evidence };
}

/** What the second model found wrong. Silence about a claim counts as a problem. */
export function reviewCheck(check: CheckResult | null, claims: readonly Claim[]): string[] {
  if (!check) return ['The check could not be read.'];
  const verdicts = new Map(check.claims.map((claim) => [claim.id, claim]));
  const problems = claims.flatMap(({ id }) => {
    const verdict = verdicts.get(id);
    if (verdict?.supported) return [];
    return [`"${id}" is not supported by the sources${verdict?.problem ? `: ${tidy(verdict.problem).slice(0, 200)}` : ''}.`];
  });
  if (!check.suitable_for_children) problems.push(`It does not suit children: ${tidy(check.concern).slice(0, 200) || 'no reason given'}.`);
  return problems;
}

/** Whether a model failure says something about this card, rather than about the service. */
const isAboutTheCard = (err: unknown): boolean => err instanceof AiError && (err.kind === 'refusal' || err.kind === 'unusable');

export interface WriteOptions {
  ask: Ask;
  /** For one model call. */
  timeoutMs: number;
  /** When to give up on the card as a whole, in the terms of Date.now(). */
  deadline: number;
}

export async function writeCard(
  subject: CardSubject,
  texts: readonly SourceText[],
  { ask, timeoutMs, deadline }: WriteOptions,
): Promise<Written> {
  const sources = cleanSources(texts);
  if (sources.length === 0) return { ok: false, reason: 'no_source', problems: [] };

  const timeLeft = () => {
    const left = Math.min(timeoutMs, deadline - Date.now());
    if (left < MIN_CALL_MS) throw new AiError('timeout', 'There was no time left to finish the card.');
    return left;
  };

  let problems: string[] = [];
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const { write, check } = cardPrompt;
      const answer = await ask('card', {
        system: write.system,
        user: write.user(subject, sources, problems),
        schema: write.schema,
        maxTokens: write.maxTokens,
        effort: write.effort,
        timeoutMs: timeLeft(),
      });
      const draft = readDraft(answer.text);
      if (!draft) {
        problems = ['The answer did not have the fields that were asked for.'];
        continue;
      }
      // The writer's own "no" is final. Asking again would only invite it to invent something.
      if (!draft.enough) return { ok: false, reason: 'unsupported', problems: ['The sources do not say enough.'] };

      const review = reviewDraft(draft, subject, sources);
      problems = review.problems;
      if (problems.length > 0) continue;

      const claims: Claim[] = [
        { id: 'introduction', text: review.body.hook },
        ...review.body.facts.map((text, i) => ({ id: `fact ${i + 1}`, text })),
      ];
      const verdict = await ask('check', {
        system: check.system,
        user: check.user(sources, claims),
        schema: check.schema,
        maxTokens: check.maxTokens,
        effort: check.effort,
        timeoutMs: timeLeft(),
      });
      problems = reviewCheck(readCheck(verdict.text), claims);
      if (problems.length === 0) return { ok: true, body: review.body, sources: review.cited, evidence: review.evidence };
    } catch (err) {
      if (!isAboutTheCard(err)) throw err;
      problems = ['The answer was cut short or could not be given.'];
    }
  }
  return { ok: false, reason: 'unsupported', problems };
}

/** The part of the sources that is most about a subject, word for word, for when there is no card. */
export function encyclopediaPassage(
  topicPath: readonly string[],
  texts: readonly SourceText[],
): { source: SourceText; text: string } | null {
  const wanted = topicPath.length > 1 ? words(topicPath.at(-1)!) : '';
  let best: { source: SourceText; text: string } | null = null;
  for (const source of cleanSources(texts)) {
    if (unsafeReason(source.title)) continue;
    // Prose only: headings and list items are shorter than this. What is not fit for children is passed over for the next one.
    const passages = source.body
      .split('\n')
      .filter((p) => p.length >= 60 && !/^=+/.test(p))
      .map((paragraph) => ({ paragraph, text: opening(paragraph) }))
      .filter(({ text }) => !unsafeReason(text));
    const about = wanted ? passages.find(({ paragraph }) => ` ${words(paragraph)} `.includes(` ${wanted} `)) : passages[0];
    const original = texts.find((text) => text.url === source.url) ?? source;
    if (about) return { source: original, text: about.text };
    if (!best && passages[0]) best = { source: original, text: passages[0].text };
  }
  return best;
}

/** The first few sentences of a paragraph. */
function opening(paragraph: string): string {
  let text = '';
  for (const sentence of paragraph.split(/(?<=[.!?]["”’)]?)\s+(?=["“‘(]?\p{Lu})/u)) {
    if (text && text.length + sentence.length > 600) break;
    text = text ? `${text} ${sentence}` : sentence;
  }
  return text.length <= 900 ? text : `${text.slice(0, 880).replace(/\s+\S*$/, '')}…`;
}

