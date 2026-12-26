import { describe, expect, it } from 'vitest';
import { isUsable, type PicturePage, toPhoto } from './pictures';

function picture(name: string, description = '', { artist = 'A. Photographer', licence = 'CC BY-SA 4.0' } = {}): PicturePage {
  return {
    title: `File:${name}.jpg`,
    imageinfo: [
      {
        url: 'https://upload.wikimedia.org/a.jpg',
        descriptionurl: 'https://commons.wikimedia.org/wiki/File:A.jpg',
        width: 3000,
        height: 2000,
        mime: 'image/jpeg',
        extmetadata: { LicenseShortName: { value: licence }, Artist: { value: artist }, ImageDescription: { value: description } },
      },
    ],
  };
}
const passes = (page: PicturePage) => isUsable(page, page.imageinfo![0]);

describe('pictures that a page for children may open with', () => {
  it.each([
    'Lynched man', 'Public hanging square', 'Topless sunbathers', 'Bodies of victims in the street', 'Protester shot dead', 'Prostitutes in windows',
    'Hanged men in 1941', 'Body of a dead soldier', 'Dead civilians after the raid', 'Execution by firing squad', 'Bloodied shirt', 'Red-light district at night',
    'Nudist beach', 'The gallows', 'Dead man’s body', 'Wounded soldiers', 'Slaughtered cattle',
  ])('leaves out "%s"', (words) => {
    expect(passes(picture(words.replaceAll(' ', '_')))).toBe(false);
    expect(passes(picture('Main street', `${words}.`))).toBe(false);
  });

  it.each([
    'Dead Sea shore', 'Hanging Gardens of Haridwar', 'Hanging bridge in Ghasa', 'Hanging Rock, Victoria', 'Lynchburg skyline', 'Lynch Street', 'Bodies of water near Oulu',
    'Death Valley dunes', 'Bloody Bay beach', 'Killarney lakes', 'Shot Tower, Dublin', 'Memorial to the victims of the flood', 'Blood Mountain trail',
    'Naked mole-rat habitat', 'Bare-throated bellbird', 'Essex coast', 'Middlesex village', 'Sussex Downs', 'Intercourse, Pennsylvania', 'Slaughter Beach, Delaware',
    'Lower Slaughter village', 'Murderkill River', 'Wounded Knee landscape', 'Bleeding heart dove in the forest', 'Dead Horse Point', 'Dead Woman\'s Pass',
    'Skull Island beach', 'Condom Cathedral', 'Bloody cranesbill in a meadow', 'Dead man’s fingers on a reef', 'Massacre Rocks State Park', 'Executive tower', 'Cape Execution Rocks Light', 'Tit Mellil town',
  ])('keeps "%s"', (words) => {
    expect(passes(picture(words.replaceAll(' ', '_')))).toBe(true);
  });
});

describe('credits', () => {
  it('names the author in full', () => {
    const artist = `The ${'very '.repeat(20)}long name of a photographic society`;
    expect(toPhoto(picture('A', '', { artist }).imageinfo![0])!.credit).toContain(artist);
  });

  it('refuses a picture that needs an author and has none', () => {
    for (const artist of ['', 'Unknown author', 'Unknown authorUnknown author']) {
      expect(passes(picture('Harbour', '', { artist }))).toBe(false);
      expect(toPhoto(picture('Harbour', '', { artist, licence: 'Public domain' }).imageinfo![0])!.credit).toBe('Photo: public domain, via Wikimedia Commons.');
    }
  });
});
