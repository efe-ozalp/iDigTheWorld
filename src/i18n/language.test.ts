import { describe, expect, it } from 'vitest';
import { buildFieldNotes } from '../lib/fieldNotes';
import { inSentence, t } from '.';
import { localeFor } from './language';

describe('numbers and times', () => {
  it.each([
    [['en-GB', 'de-DE'], 'en-GB', '12,742'],
    [['de-DE'], 'en-DE', '12.742'],
    [['hi'], 'en-IN', '12,742'],
    [['not a tag', 'fr-CH'], 'en-CH', '12’742'],
    [[], 'en', '12,742'],
  ])('follow a visitor who reads %j, in English', (wanted, locale, number) => {
    expect(localeFor(wanted)).toBe(locale);
    expect(new Intl.NumberFormat(locale).format(12742)).toBe(number);
    const day = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date('2026-12-25'));
    expect(day).toBe('Friday');
  });
});

describe('names in a sentence', () => {
  it.each([
    ['Indian Ocean', true, 'the Indian Ocean'],
    ['Bay of Bengal', true, 'the Bay of Bengal'],
    ['Lake Superior', true, 'Lake Superior'],
    ['Hudson Bay', true, 'Hudson Bay'],
    ['Dead Sea', true, 'the Dead Sea'],
    ['The Netherlands', false, 'the Netherlands'],
    ['Northern Territory', false, 'the Northern Territory'],
    ['Peru', false, 'Peru'],
  ])('%s', (name, isWater, wanted) => expect(inSentence(name, isWater)).toBe(wanted));
});

describe('the field notes', () => {
  const place = { name: 'Lake Superior', country: '', isOcean: true, summary: 'A lake.', photoUrl: '', photoCredit: '', lat: 47.7, lon: -87.5 };

  it('fall back to the numbers when nothing is written about a place', () => {
    const notes = buildFieldNotes({ travelled: true, exit: place, place: null, facts: [], localTime: '' });
    expect(notes[0]).toMatchObject({ heading: t('common.notes.about.spot'), text: t('common.notes.unknown') });
    expect(notes.at(-1)).toMatchObject({ kind: 'rows' });
  });

  it('name a lake as a lake', () => {
    expect(buildFieldNotes({ travelled: true, exit: place, place, facts: [], localTime: '' })[0].heading).toBe('About Lake Superior');
  });
});
