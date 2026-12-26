import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { places } from '../server/places.js';
import type { Place } from '../shared/types.js';
import { testCtx } from '../test/helpers.js';
import { antipodeFacts, directionFrom, hints } from './hints.js';
import { isReadable } from './write-hints.js';
import { bannedFor, everydayWordsToAvoid, guessIsRight, leaksIn, namesInSources } from './leaks.js';
import { fakeModel, keyedEnv, MADRID_SOURCES, source, type Answers } from './test-kit.js';

const placeOf = (name: string, countryCode: string, country: string, region = ''): Place => ({
  placeId: 'gn:1', name, region, country, countryCode, isOcean: false, lat: 0, lon: 0, summary: '', photoUrl: '', photoCredit: '',
});
const leaks = (text: string, place: Place, sources = [] as typeof MADRID_SOURCES) => leaksIn(text, bannedFor(place, sources));

describe('leaks', () => {
  const madrid = placeOf('Madrid', 'ES', 'Spain', 'Community of Madrid');

  it.each([
    ['Spain itself', 'Find the middle of Spain.'],
    ['capitals', 'MADRID is waiting.'],
    ['accents', 'They say Mádrid here.'],
    ['the name inside a word', 'The Madridistas cheer.'],
    ['what its people are called', 'A madrileño stew warms you.'],
    ['the adjective', 'Listen to a Spanish guitar.'],
    ['the people', 'Many Spaniards live here.'],
    ['the country in its own language', 'Welcome to España!'],
    ['spelled out letters', 'Say M-a-d-r-i-d aloud.'],
    ['a split name', 'Look for Mad-rid.'],
    ['degrees', 'It lies at 40° north.'],
    ['decimals', 'Go to 40.4165 and dig.'],
    ['degrees in words', 'It is forty degrees north of the line.'],
    ['a line of latitude', 'Follow the 40th parallel.'],
  ])('finds %s', (_what, text) => expect(leaks(text, madrid)).not.toEqual([]));

  it('lets an honest hint through', () => {
    expect(leaks('On a high, dry plain in the south of Europe, summers reach 35 degrees and winters are cool.', madrid)).toEqual([]);
  });

  it.each([
    ['PE', 'Peru', 'Peruvian'], ['NL', 'Netherlands', 'Dutch'], ['CH', 'Switzerland', 'Swiss'], ['TH', 'Thailand', 'Thais'],
    ['GR', 'Greece', 'Hellenic'], ['MM', 'Myanmar', 'Burmese'], ['PH', 'Philippines', 'Filipino'], ['DK', 'Denmark', 'Danes'],
    ['PL', 'Poland', 'Polish'], ['CI', 'Ivory Coast', 'Ivorian'], ['NZ', 'New Zealand', 'Kiwis'], ['GB', 'United Kingdom', 'Welsh'],
    ['US', 'United States', 'the U.S.'], ['CD', 'Democratic Republic of the Congo', 'Congolese'], ['LS', 'Lesotho', 'Basotho'],
  ])('knows the people of %s', (code, country, said) => {
    expect(leaks(`Here ${said} people grow maize.`, placeOf('Xyzzy', code, country))).not.toEqual([]);
  });

  it('bans parts of a long name, but not plain words in it', () => {
    const place = placeOf('San Miguel de Allende', 'MX', 'Mexico', 'Guanajuato');
    expect(leaks('Allende was a hero.', place)).not.toEqual([]);
    expect(leaks('Guanajuatense cooks love it.', place)).not.toEqual([]);
    expect(leaks('The san of the desert and the de facto rule.', place)).toEqual([]);
  });

  it('treats very short names as words, so that ordinary text survives', () => {
    const us = placeOf('Xyzzy', 'US', 'United States');
    expect(leaks('This river tells us a story.', us)).toEqual([]);
    expect(leaks('A state of the US.', us)).not.toEqual([]);
    expect(leaks('Goan fish curry', placeOf('Goa', 'IN', 'India'))).not.toEqual([]);
  });

  it('warns the writer about everyday words a name hides in', () => {
    expect(everydayWordsToAvoid(bannedFor(placeOf('Cusco', 'PE', 'Peru'), []))).toContain('climate'); // Lima
    expect(everydayWordsToAvoid(bannedFor(madrid, []))).toEqual([]);
  });

  it('learns other names from the first lines of the article', () => {
    const bogota = placeOf('Bogotá', 'CO', 'Colombia');
    const sources = [source('Bogotá', 'Bogotá, officially Bogotá, Distrito Capital, and formerly known as Santa Fe de Bogotá, is a city. It is nicknamed the "Athens of South America".')];
    expect(namesInSources(bogota, sources)).toEqual(expect.arrayContaining(['Santa Fe de Bogotá']));
    const mumbai = [source('Mumbai', 'Mumbai (Marathi: Mumbaī), also known as Bombay, is a port.')];
    expect(leaks('Once called Bombay.', placeOf('Mumbai', 'IN', 'India'), mumbai)).not.toEqual([]);
  });

  it('bans the name of a sea', () => {
    const ocean = { ...placeOf('Indian Ocean', '', ''), countryCode: undefined, isOcean: true, oceanName: 'Indian Ocean' };
    expect(leaks('The Indian coast is far away.', ocean)).not.toEqual([]);
    expect(leaks('A warm ocean with monsoon winds.', ocean)).toEqual([]);
  });

  it('recognises a right guess', () => {
    expect(guessIsRight('Bogota, Colombia', placeOf('Bogotá', 'CO', 'Colombia'))).toBe(true);
    expect(guessIsRight('Medellín, Colombia', placeOf('Bogotá', 'CO', 'Colombia'))).toBe(false);
  });
});

const madrid = (await places.byId('gn:3117735', testCtx()))!;

const good = () => ({
  enough: true,
  region: {
    text: 'Look for a high plain in the south of a small, crowded continent. Winters are cool, summers are hot, and rain is rare.',
    source: 1,
    quote: 'The climate has cool winters and hot summers, with little rain.',
  },
  culture: {
    text: 'In winter, people here warm up with a stew of chickpeas, vegetables and pork. The broth comes first, as a course of its own.',
    source: 2,
    quote: 'It is served in two or three courses, beginning with the broth.',
  },
  giveaway: {
    text: 'A king has his seat here, in a palace begun in 1738 after an old fortress burned down on Christmas Eve.',
    source: 1,
    quote: 'The Royal Palace was built between 1738 and 1755 on the site of an old fortress',
  },
  antipode: 'Begin on a pair of green islands far down in the Pacific, not far from Christchurch in New Zealand.',
});
const approved = () => ({
  claims: ['region', 'culture', 'giveaway', 'antipode'].map((id) => ({ id, supported: true, problem: '' })),
  each_narrower: true,
  suitable_for_children: true,
  concern: '',
});
const elsewhere = { guesses: ['Ankara, Turkey', 'Sofia, Bulgaria', 'Athens, Greece'] };
const answers: Answers = { hints: good, 'hint-check': approved, guess: elsewhere };

describe('writing the daily hints', () => {
  const ctx = { ...testCtx('2027-02-01T12:00:00Z'), env: keyedEnv() };
  const logged: string[] = [];
  beforeEach(async () => {
    logged.length = 0;
    for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...line) => void logged.push(line.join(' ')));
    await ctx.env.CONTENT.prepare('DELETE FROM ai_spend').run();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    // The place is secret until its day is over.
    expect(logged.join('\n')).not.toMatch(/madrid|spain|chickpeas|3117735/i);
  });

  it('gives four hints in order, on the hint model', async () => {
    const sent = fakeModel(answers);
    const set = await hints.write(madrid, MADRID_SOURCES, ctx);
    expect(set.map(({ level, kind }) => [level, kind])).toEqual([[1, 'region'], [2, 'culture'], [3, 'giveaway'], [4, 'antipode']]);
    expect(set[0].text).toBe(good().region.text);
    expect(sent.map((s) => s.call).sort()).toEqual(['guess', 'hint-check', 'hints']);
    expect(new Set(sent.map((s) => s.body.model))).toEqual(new Set(['claude-sonnet-5-6']));
    // The guesser gets the first hint and nothing else.
    expect(sent.find((s) => s.call === 'guess')!.body.messages[0].content).toBe(`The hint: ${good().region.text}`);
  });

  it.each<[string, Answers, RegExp]>([
    ['a hint leaks', { hints: () => ({ ...good(), culture: { ...good().culture, text: 'In winter, Spaniards here warm up with a stew of chickpeas, vegetables and pork.' } }) }, /gives the place away with: spaniard/],
    ['a fact is unsupported', { 'hint-check': () => ({ ...approved(), claims: approved().claims.map((c) => (c.id === 'giveaway' ? { ...c, supported: false, problem: 'No king is mentioned.' } : c)) }) }, /No king is mentioned/],
    ['the place can be guessed from the first', { guess: { guesses: ['Rome, Italy', 'Madrid, Spain'] } }, /guessed from this hint alone/],
    ['they do not get easier', { 'hint-check': () => ({ ...approved(), each_narrower: false }) }, /narrow the search/],
    ['a quote is made up', { hints: () => ({ ...good(), region: { ...good().region, quote: 'This is not in any of the sources at all' } }) }, /quote is not in the sources/],
  ])('writes them again when %s, and gives up after three rounds', async (_what, bad, reason) => {
    const [call, answer] = Object.entries(bad)[0];
    const once = fakeModel({ ...answers, [call]: (_r: unknown, n: number) => (n === 1 ? (typeof answer === 'function' ? answer(_r as never, n) : answer) : typeof (answers as never)[call] === 'function' ? ((answers as never)[call] as () => unknown)() : (answers as never)[call]) });
    expect(await hints.write(madrid, MADRID_SOURCES, ctx)).toHaveLength(4);
    expect(once.filter((s) => s.call === 'hints')[1].body.messages[0].content).toMatch(reason);

    vi.mocked(fetch).mockRestore();
    const always = fakeModel({ ...answers, ...bad });
    const error = await hints.write(madrid, MADRID_SOURCES, ctx).catch((err: Error) => err);
    expect(error).toMatchObject({ name: 'HintError' });
    expect((error as Error).message).not.toMatch(/madrid|spain/i);
    expect(always.filter((s) => s.call === 'hints')).toHaveLength(3);
  });

  it('puts the fourth hint plainly when the written one is wrong or leaks', async () => {
    for (const antipode of ['Start in Australia.', 'Start in New Zealand, across from Spain.', 'Start 9 km from Christchurch.']) {
      fakeModel({ ...answers, hints: () => ({ ...good(), antipode }) });
      const text = (await hints.write(madrid, MADRID_SOURCES, ctx))[3].text;
      expect(text).toMatch(/^Start your hole/);
      expect(text).toContain('New Zealand');
      vi.mocked(fetch).mockRestore();
    }
  });

  it('passes on trouble with the service, so the job can try the same place later', async () => {
    fakeModel({ hints: () => Response.json({ type: 'error', error: { type: 'x', message: 'x' } }, { status: 529 }) });
    await expect(hints.write(madrid, MADRID_SOURCES, ctx)).rejects.toMatchObject({ name: 'AiError', kind: 'upstream' });
    await expect(hints.write(madrid, [], ctx)).rejects.toMatchObject({ name: 'HintError' });
    await expect(hints.write(madrid, MADRID_SOURCES, { ...ctx, env: keyedEnv({ AI_DAILY_CAP_USD: '0' }) })).rejects.toMatchObject({ name: 'BudgetError' });
  });

  it('uses stand-ins without a key on a developer machine only', async () => {
    expect((await hints.write(madrid, MADRID_SOURCES, testCtx()))[0].text).toContain('stand-in');
    const production = { ...testCtx(), env: { ...testCtx().env, ENVIRONMENT: 'production' } };
    await expect(hints.write(madrid, MADRID_SOURCES, production)).rejects.toMatchObject({ kind: 'config' });
  });
});

describe('where to start digging', () => {
  it('is worked out from the map', async () => {
    expect(directionFrom({ lat: 0, lon: 0 }, { lat: 0, lon: 10 })).toBe('east');
    expect(directionFrom({ lat: 0, lon: 179 }, { lat: -0.1, lon: -179 })).toBe('east');
    expect(directionFrom({ lat: 10, lon: 0 }, { lat: 0, lon: -10 })).toBe('south-west');
    const ctx = testCtx();
    const { facts, plain } = await antipodeFacts((await places.byId('gn:5261457', ctx))!, ctx);
    expect(facts).toMatch(/open water, in the Indian Ocean, about \d+00 km [a-z-]+ of /);
    expect(isReadable(plain)).toBe(true);
  });
});
