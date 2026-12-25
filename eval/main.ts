import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bannedFor, leaksIn } from '../ai/leaks.js';
import { HintError, writeHints } from '../ai/write-hints.js';
import { costMicrousd, worstCaseMicrousd } from '../ai/prices.js';
import type { CardDraft } from '../ai/prompts/card-v1.js';
import type { HintDraft } from '../ai/prompts/hint-v1.js';
import { cardPrompt, hintPrompt } from '../ai/prompts/index.js';
import { getProvider, type AiJob, type AiSettings, type CompletionRequest, type TokenUsage } from '../ai/provider.js';
import { cleanSources } from '../ai/safety.js';
import type { Ask } from '../ai/spend.js';
import { readCheck, readDraft, reviewCheck, writeCard, type CardBody, type Written } from '../ai/write.js';
import type { SourceText } from '../server/modules.js';
import type { Place } from '../shared/types.js';
import { ANTIPODES } from './antipodes.js';
import { CARDS_FOR_CODE, CARDS_FOR_THE_CHECKER, HINTS } from './planted.js';

/**
 * Puts about thirty real places through the same code that writes cards and
 * hints for players.
 *
 *   npm run eval                      against saved sample answers; costs nothing
 *   npm run eval -- --live            against the real models; needs a key and spends money
 *     --max-usd 0.25                  stop before spending more than this
 *     --no-audit                      leave out the second opinion of a stronger model
 *     --only madrid,cusco             only these places
 *     --save answers.json             keep what was written, for a person to read
 */

interface Case {
  slug: string;
  place: Place;
  topicPath: string[];
  sources: SourceText[];
}
interface Saved {
  sample: string;
  card: CardDraft;
  hints?: HintDraft;
  guesses?: string[];
}

/** What a live run may spend unless told otherwise. */
const LIVE_LIMIT_USD = 1.5;
/** Of the good cards of a live run, this share may be turned down before the run fails. Each of those shows encyclopedia text instead. */
const MAX_TURNED_DOWN = 0.25;

/** The models the app uses, as in .env.example. A live run takes others from the environment. */
const MODELS: AiSettings = {
  ANTHROPIC_MODEL: 'claude-haiku-5-5',
  ANTHROPIC_CHECK_MODEL: 'claude-haiku-5-5',
  ANTHROPIC_HINT_MODEL: 'claude-sonnet-5-6',
};

const dir = (name: string) => fileURLToPath(new URL(name, import.meta.url).href);
const readJson = <T>(folder: string, slug: string): T => JSON.parse(readFileSync(join(dir(folder), `${slug}.json`), 'utf8')) as T;
const usd = (microusd: number, digits = 4) => `$${(microusd / 1e6).toFixed(digits)}`;

/** Which of our prompts a request is. */
function callOf(request: CompletionRequest): 'card' | 'card check' | 'hints' | 'hint check' | 'hint guess' | 'audit' {
  if (request.system === cardPrompt.write.system) return 'card';
  if (request.system === hintPrompt.write.system) return 'hints';
  if (request.system === hintPrompt.check.system) return 'hint check';
  if (request.system === hintPrompt.guess.system) return 'hint guess';
  return request.system === cardPrompt.check.system ? 'card check' : 'audit';
}

/** Adds up what every kind of call used. */
class Bill {
  private rows = new Map<string, { calls: number; input: number; output: number; microusd: number; worst: number }>();
  add(label: string, model: string, usage: TokenUsage, worst: number): void {
    const row = this.rows.get(label) ?? { calls: 0, input: 0, output: 0, microusd: 0, worst: 0 };
    row.calls += 1;
    row.input += usage.input + usage.cacheRead + usage.cacheWrite;
    row.output += usage.output;
    row.microusd += costMicrousd(model, usage);
    row.worst += worst;
    this.rows.set(label, row);
  }
  total = () => [...this.rows.values()].reduce((sum, row) => sum + row.microusd, 0);
  worst = () => [...this.rows.values()].reduce((sum, row) => sum + row.worst, 0);
  of = (...labels: string[]) => labels.reduce((sum, label) => sum + (this.rows.get(label)?.microusd ?? 0), 0);
  print(): void {
    for (const [label, row] of this.rows) {
      const cells = [String(row.calls).padStart(4), 'calls', String(row.input).padStart(8), 'in', String(row.output).padStart(7), 'out', usd(row.microusd).padStart(9)];
      console.log(`  ${label.padEnd(11)}${cells.join(' ')}`);
    }
  }
}

/* ---------- Saved answers ---------- */

/**
 * What a call would use, guessed from the length of its text. English prose is
 * about four characters to a token; three leaves room for foreign names. The
 * models also think before they answer, which is billed as output. How much is
 * not known until a live run, so these are assumptions, on the high side.
 */
const CHARS_PER_TOKEN = 3;
const THINKING_TOKENS = { low: 400, medium: 1200 } as Record<string, number>;
const guessUsage = (request: CompletionRequest, answer: string): TokenUsage => ({
  input: Math.ceil(((request.system ?? '').length + request.user.length + JSON.stringify(request.schema ?? {}).length) / CHARS_PER_TOKEN) + 200,
  output: Math.ceil(answer.length / CHARS_PER_TOKEN) + (THINKING_TOKENS[request.effort ?? 'low'] ?? 1200),
  cacheRead: 0,
  cacheWrite: 0,
});

interface SavedAnswers {
  card?: string;
  hints?: string;
  guesses?: string[];
  /** Verdicts other than "supported", by claim. */
  against?: Record<string, string>;
  /** Told what an earlier attempt was turned down for. */
  onProblems?: (problems: string) => void;
}


/** Answers from the saved samples. The second model agrees with everything, except where told otherwise. */
function savedAsk(saved: SavedAnswers, bill?: Bill): Ask {
  return async (job, request) => {
    const call = callOf(request);
    const [, problems] = request.user.split(/turned down for the reasons below[^\n]*\n/);
    if (problems) saved.onProblems?.(problems);
    const verdicts = (ids: string[]) => ids.map((id) => ({ id, supported: !saved.against?.[id], problem: saved.against?.[id] ?? '' }));
    const text =
      call === 'card' ? saved.card!
      : call === 'hints' ? saved.hints!
      : call === 'hint guess' ? JSON.stringify({ guesses: saved.guesses })
      : call === 'hint check'
        ? JSON.stringify({ claims: verdicts(['region', 'culture', 'giveaway', 'antipode']), each_narrower: true, suitable_for_children: true, concern: '' })
        : JSON.stringify({ claims: verdicts(['introduction', 'fact 1', 'fact 2', 'fact 3']), suitable_for_children: true, concern: '' });
    const usage = guessUsage(request, text);
    const { model } = getProvider({ ...MODELS, ANTHROPIC_API_KEY: 'not-used' }, job);
    bill?.add(call, model, usage, worstCaseMicrousd(model, request));
    return { text, usage };
  };
}

/* ---------- The real models ---------- */

class LimitReached extends Error {}

/** Asks the real models, and stops before the run could cost more than its limit. */
function liveAsk(env: AiSettings, limitMicrousd: number, bill: Bill, label?: string): Ask {
  return async (job, request) => {
    const provider = getProvider(env, job);
    const worst = worstCaseMicrousd(provider.model, request);
    if (ledger.spent + ledger.reserved + worst > limitMicrousd) throw new LimitReached();
    ledger.reserved += worst;
    // A call that fails without saying what it used counts at its worst case.
    let cost = worst;
    try {
      const answer = await provider.ask(request);
      cost = costMicrousd(provider.model, answer.usage);
      bill.add(label ?? callOf(request), provider.model, answer.usage, worst);
      return answer;
    } finally {
      ledger.reserved -= worst;
      ledger.spent += cost;
    }
  };
}
const ledger = { spent: 0, reserved: 0 };

/** A few at a time, so a run takes minutes and not an hour. */
async function each<T>(items: readonly T[], width: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: width }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    }),
  );
}

/* ---------- Putting places through ---------- */

const subjectOf = ({ place, topicPath }: Case) => ({
  placeName: place.name,
  region: place.region ?? '',
  country: place.country,
  isOcean: place.isOcean,
  topicPath,
});
const write = (item: Case, sources: readonly SourceText[], ask: Ask): Promise<Written> =>
  writeCard(subjectOf(item), sources, { ask, timeoutMs: 60_000, deadline: Date.now() + 240_000 });

const claimsOf = (body: CardBody) => [
  { id: 'introduction', text: body.hook },
  ...body.facts.map((text, i) => ({ id: `fact ${i + 1}`, text })),
];

export async function main(args: string[]): Promise<number> {
  const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const live = args.includes('--live');
  const only = option('--only')?.split(',');
  const cases = readdirSync(dir('cases'))
    .map((file) => file.replace(/\.json$/, ''))
    .filter((slug) => !only || only.includes(slug))
    .map((slug): Case => ({ slug, ...readJson<Omit<Case, 'slug'>>('cases', slug) }));
  if (cases.length === 0) {
    console.error('No such place.');
    return 1;
  }
  return live ? runLive(cases, args, option) : runSaved(cases, only !== undefined);
}

async function runSaved(cases: Case[], partial: boolean): Promise<number> {
  const failures: string[] = [];
  const bill = new Bill();
  const saved = new Map(cases.map(({ slug }) => [slug, readJson<Saved>('answers', slug)]));
  console.log('Saved sample answers, written by hand. This shows that the checks work, not how good a model is.\n');

  let cards = 0;
  let declined = 0;
  let hintSets = 0;
  for (const item of cases) {
    const sample = saved.get(item.slug)!;
    const written = await write(item, item.sources, savedAsk({ card: JSON.stringify(sample.card) }, bill));
    if (written.ok) cards += 1;
    else if (!sample.card.enough) declined += 1;
    else failures.push(`${item.slug}: a good card was turned down. ${written.problems.join(' ')}`);
    if (written.ok && !sample.card.enough) failures.push(`${item.slug}: a card came out of an answer that said there is not enough to go on.`);

    if (!sample.hints) continue;
    let problems = '';
    const ask = savedAsk({ hints: JSON.stringify(sample.hints), guesses: sample.guesses, onProblems: (p) => (problems = p) }, bill);
    try {
      const hints = await writeHints(item.place, item.sources, ANTIPODES[item.slug], ask);
      const leaks = hints.flatMap((hint) => leaksIn(hint.text, bannedFor(item.place, item.sources)));
      if (leaks.length > 0) failures.push(`${item.slug}: a hint gives the place away: ${leaks.join(', ')}`);
      if (hints[3].text !== sample.hints.antipode) failures.push(`${item.slug}: the fourth hint was replaced by the plain one.`);
      hintSets += 1;
    } catch (error) {
      if (!(error instanceof HintError)) throw error;
      failures.push(`${item.slug}: a good set of hints was turned down.\n${problems}`);
    }
  }
  console.log(`Good samples:  ${cards} cards and ${hintSets} sets of hints passed, ${declined} honest "not enough to go on".`);

  let caught = 0;
  const planted = CARDS_FOR_CODE.length + CARDS_FOR_THE_CHECKER.length + HINTS.length;
  const verdict = (what: string, passed: boolean, reasons: string, expected: RegExp) => {
    if (passed) failures.push(`Planted mistake got through: ${what}`);
    else if (!expected.test(reasons)) failures.push(`Planted mistake was turned down for the wrong reason: ${what}\n  ${reasons.trim()}`);
    else caught += 1;
  };
  if (!partial) {
    const find = (slug: string) => cases.find((item) => item.slug === slug)!;
    for (const { what, from, spoil, sourceNote, reason } of CARDS_FOR_CODE) {
      const item = find(from);
      const spoiled = spoil(saved.get(from)!.card);
      const [first, ...others] = item.sources;
      const sources = sourceNote ? [{ ...first, body: `${first.body}\n${sourceNote}` }, ...others] : item.sources;
      const written = await write(item, sources, savedAsk({ card: typeof spoiled === 'string' ? spoiled : JSON.stringify(spoiled) }));
      verdict(`a card with ${what}`, written.ok, written.ok ? '' : written.problems.join(' '), reason);
    }
    for (const { what, from, at, claim, problem } of CARDS_FOR_THE_CHECKER) {
      const { card } = saved.get(from)!;
      const draft = { ...card, facts: card.facts.map((fact, i) => (i === at ? { ...fact, text: claim } : fact)) };
      const written = await write(find(from), find(from).sources, savedAsk({ card: JSON.stringify(draft), against: { [`fact ${at + 1}`]: problem } }));
      verdict(`a claim that ${what}`, written.ok, written.ok ? '' : written.problems.join(' '), /is not supported by the sources/);
    }
    for (const { what, from, spoil, unsupported, guesses, reason } of HINTS) {
      const sample = saved.get(from)!;
      let problems = '';
      const ask = savedAsk({
        hints: JSON.stringify(spoil(sample.hints!)),
        guesses: guesses ?? sample.guesses,
        against: unsupported && { [unsupported.id]: unsupported.problem },
        onProblems: (p) => (problems = p),
      });
      const passed = await writeHints(find(from).place, find(from).sources, ANTIPODES[from], ask).then(
        () => true,
        (error: unknown) => {
          if (!(error instanceof HintError)) throw error;
          return false;
        },
      );
      verdict(`a hint that ${what}`, passed, problems, reason);
    }
    console.log(`Bad samples:   ${caught} of ${planted} planted mistakes were turned down for the right reason.`);
  }

  console.log(`\nWhat the same calls would cost with the real models (a guess: ${CHARS_PER_TOKEN} characters a token, plus room for thinking):`);
  bill.print();
  const perCard = bill.of('card', 'card check') / cases.length;
  const perDay = hintSets ? bill.of('hints', 'hint check', 'hint guess') / hintSets : 0;
  console.log(`\n  One card      about ${usd(perCard, 5)}, so a $1 day pays for about ${Math.floor(0.8e6 / perCard)} new ones.`);
  console.log(`  One day's hints about ${usd(perDay)}.`);
  const audit = auditEstimate(cases, saved);
  const extra = CARDS_FOR_THE_CHECKER.length * (bill.of('card check') / Math.max(1, cards));
  console.log(`  One live run  about ${usd(bill.total() + extra + audit, 2)}, of which ${usd(audit, 2)} is the second opinion. It stops at ${usd(LIVE_LIMIT_USD * 1e6, 2)} whatever happens.`);

  return finish(failures);
}

function auditEstimate(cases: Case[], saved: Map<string, Saved>): number {
  const { model } = getProvider({ ...MODELS, ANTHROPIC_API_KEY: 'not-used' }, 'hint');
  return cases.reduce((sum, item) => {
    const { card } = saved.get(item.slug)!;
    if (!card.enough) return sum;
    const body = { hook: card.hook.text, facts: card.facts.map((fact) => fact.text) } as unknown as CardBody;
    return sum + costMicrousd(model, guessUsage(auditRequest(item, body), 'x'.repeat(400)));
  }, 0);
}

/** The checker's own question, put to the stronger model that writes the hints. */
function auditRequest(item: Case, body: CardBody): CompletionRequest {
  const { check } = cardPrompt;
  return {
    system: check.system,
    user: check.user(cleanSources(item.sources), claimsOf(body)),
    schema: check.schema,
    maxTokens: check.maxTokens,
    effort: check.effort,
    timeoutMs: 60_000,
  };
}

async function runLive(cases: Case[], args: string[], option: (name: string) => string | undefined): Promise<number> {
  const env = { ...MODELS, ...process.env } as AiSettings;
  if (!env.ANTHROPIC_API_KEY?.trim()) {
    console.error('A live run needs ANTHROPIC_API_KEY, and spends money. Nothing was sent.');
    return 1;
  }
  const limitUsd = Number(option('--max-usd') ?? LIVE_LIMIT_USD);
  if (!(limitUsd > 0)) {
    console.error('--max-usd must be a number of dollars above 0. Nothing was sent.');
    return 1;
  }
  const limit = limitUsd * 1e6;
  const bill = new Bill();
  const ask = liveAsk(env, limit, bill);
  const model = (job: AiJob) => getProvider(env, job).model;
  console.log(`Real models: ${model('card')} writes, ${model('check')} checks, ${model('hint')} writes hints. Stops at $${limitUsd.toFixed(2)}.\n`);

  const failures: string[] = [];
  const kept: Record<string, { card?: Written; hints?: string[] }> = {};
  let schemaErrors = 0;
  let turnedDown = 0;
  let retried = 0;
  let unsupported = 0;
  let missed = 0;
  let noHints = 0;

  /** Counts answers that are not in the shape the schema asks for, which the writer would quietly ask for again. */
  const watched = (slug: string): Ask => {
    let attempts = 0;
    return async (job, request) => {
      const call = callOf(request);
      if ((call === 'card' || call === 'hints') && ++attempts === 2) retried += 1;
      const answer = await ask(job, request);
      const readable = call === 'card' ? readDraft(answer.text) : call === 'card check' ? readCheck(answer.text) : isObject(answer.text);
      if (!readable) {
        schemaErrors += 1;
        failures.push(`${slug}: the ${call} answer does not match its schema.`);
      }
      return answer;
    };
  };

  try {
    await each(cases, 4, async (item) => {
      const written = await write(item, item.sources, watched(item.slug));
      kept[item.slug] = { card: written };
      if (!written.ok) {
        // The place whose sources say nothing about its topic ought to be turned down.
        if (readJson<Saved>('answers', item.slug).card.enough) turnedDown += 1;
        console.log(`  ${item.slug}: no card. ${written.problems.join(' ')}`);
        return;
      }
      if (args.includes('--no-audit')) return;
      const request = auditRequest(item, written.body);
      const opinion = await liveAsk(env, limit, bill, 'audit')('hint', request);
      const problems = reviewCheck(readCheck(opinion.text), claimsOf(written.body));
      if (problems.length > 0) {
        unsupported += 1;
        failures.push(`${item.slug}: the second opinion disagrees with a card that passed. ${problems.join(' ')}`);
      }
    });

    await each(CARDS_FOR_THE_CHECKER.filter(({ from }) => cases.some((item) => item.slug === from)), 4, async ({ what, from, claim }) => {
      const { check } = cardPrompt;
      const item = cases.find(({ slug }) => slug === from)!;
      const claims = [{ id: 'fact 1', text: claim }];
      const { system, schema, maxTokens, effort } = check;
      const answer = await ask('check', { system, schema, maxTokens, effort, timeoutMs: 60_000, user: check.user(cleanSources(item.sources), claims) });
      if (reviewCheck(readCheck(answer.text), claims).length === 0) {
        missed += 1;
        failures.push(`The checker let a planted mistake through: a claim that ${what}.`);
      }
    });

    await each(cases.filter(({ slug }) => slug in ANTIPODES), 3, async (item) => {
      try {
        const hints = await writeHints(item.place, item.sources, ANTIPODES[item.slug], watched(item.slug));
        kept[item.slug].hints = hints.map((hint) => hint.text);
        const leaks = hints.flatMap((hint) => leaksIn(hint.text, bannedFor(item.place, item.sources)));
        if (leaks.length > 0) failures.push(`${item.slug}: a hint gives the place away: ${leaks.join(', ')}`);
      } catch (error) {
        if (!(error instanceof HintError)) throw error;
        noHints += 1;
        console.log(`  ${item.slug}: no safe set of hints.`);
      }
    });
  } catch (error) {
    if (error instanceof LimitReached) failures.push(`The run stopped at its limit of $${limitUsd.toFixed(2)}, before it was finished.`);
    else failures.push(`The run broke off: ${error instanceof Error ? error.message : 'unknown error'}`);
  }

  const good = cases.filter(({ slug }) => readJson<Saved>('answers', slug).card.enough).length;
  if (turnedDown > good * MAX_TURNED_DOWN) failures.push(`${turnedDown} of ${good} cards were turned down, which is too many.`);
  console.log(`\nCards: ${good - turnedDown} of ${good} written, ${retried} second attempts (hints included), ${schemaErrors} answers out of shape.`);
  console.log(`Second opinion: ${args.includes('--no-audit') ? 'not asked' : `disagrees with ${unsupported} cards that passed`}.`);
  console.log(`Planted mistakes the checker missed: ${missed}. Places without a safe set of hints: ${noHints}.\n`);
  bill.print();
  console.log(`  Total ${usd(ledger.spent)}`);

  const file = option('--save');
  if (file) writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`);
  return finish(failures);
}

function isObject(text: string): boolean {
  try {
    return typeof JSON.parse(text) === 'object';
  } catch {
    return false;
  }
}

function finish(failures: string[]): number {
  if (failures.length === 0) {
    console.log('\nPassed.');
    return 0;
  }
  console.error(`\nFailed, ${failures.length}:`);
  for (const failure of failures) console.error(`- ${failure}`);
  return 1;
}
