import { describe, expect, it } from 'vitest';
import { secureRandom } from '../pick.js';
import { FRAMES } from './frames.js';
import { drawSticker, sceneFor, type SceneName } from './index.js';
import { PALETTES } from './palettes.js';
import { SCENES } from './scenes.js';
import { escapeXml, fit, widthOf } from './text.js';

const scenes = Object.keys(SCENES) as SceneName[];
const draw = (place: string, country = 'Chile', more: Partial<Parameters<typeof drawSticker>[0]> = {}) =>
  drawSticker({ place, country, day: '2026-12-24', scene: 'mountain', random: secureRandom, ...more });

/** Every element, checked for balance: the runtime has no XML parser to ask. */
function assertWellFormed(svg: string): void {
  const open: string[] = [];
  let rest = svg;
  while (rest) {
    const text = /^[^<]+/.exec(rest);
    if (text) {
      expect(text[0].replace(/&(?:amp|lt|gt|quot|#39);/g, '')).not.toMatch(/&/);
      rest = rest.slice(text[0].length);
      continue;
    }
    const tag = /^<(\/?)([a-zA-Z]+)((?:\s[\w:-]+="[^"<]*")*)\s*(\/?)>/.exec(rest);
    expect(tag, rest.slice(0, 80)).not.toBeNull();
    if (tag![1]) expect(open.pop()).toBe(tag![2]);
    else if (!tag![4]) open.push(tag![2]);
    rest = rest.slice(tag![0].length);
  }
  expect(open).toEqual([]);
}

const NAMES = [
  'Å',
  'Bogotá',
  'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch',
  'Bang Krung Thep Maha Nakhon Amon Rattanakosin Mahinthara Ayuthaya Mahadilok Phop Noppharat',
  '東京',
  '古古古古古古古古古古古古古古古古古古古古古古古古古古古古古古',
  'القاهرة',
  'श्रीनगर',
  'Петропавловск-Камчатский',
  'W'.repeat(400),
  '👩‍👩‍👧‍👦'.repeat(30),
];

describe('the drawing', () => {
  it('is sound in every shape, set of inks and picture', () => {
    for (let i = 0; i < Math.max(FRAMES.length * PALETTES.length, scenes.length); i++) {
      const svg = draw('Valparaíso', 'Chile', { frame: i % FRAMES.length, palette: i % PALETTES.length, scene: scenes[i % scenes.length] });
      assertWellFormed(svg);
      expect(svg).not.toMatch(/undefined|NaN|\[object/);
      expect(svg.length).toBeLessThan(80_000);
    }
  });

  it('describes itself in words', () => {
    const svg = draw('Valparaíso', 'Chile', { scene: 'harbour', frame: 0 });
    expect(svg).toContain('<title id="t">Sticker: Valparaíso, Chile</title>');
    expect(svg).toContain('<desc id="d">A round sticker showing sailing boats in a harbour, for 24 December 2026.</desc>');
    expect(svg).toContain('24 DEC 2026');
    expect(draw('Coral Sea', '')).toContain('OPEN OCEAN');
    expect(draw('Singapore', 'Singapore')).toContain('<title id="t">Sticker: Singapore</title>');
  });

  it('runs nothing and loads nothing', () => {
    for (const scene of scenes) {
      const svg = draw(`"><script>alert(1)</script><image href='https://evil.test/x.png'/>`, `' onload='x`, { scene });
      assertWellFormed(svg);
      expect(svg).not.toMatch(/<(?:script|image|use|a|foreignObject|style|iframe|animate|set)\b/i);
      expect(svg).not.toMatch(/\s(?:on\w+|href|src|xlink:href|style)="/i);
      // The only addresses are the SVG namespace and the drawing's own patterns.
      expect(svg.match(/https?:\/\/[^\s"&<]+/g)!.filter((url) => url !== 'http://www.w3.org/2000/svg').every((url) => url.startsWith('https://evil.test'))).toBe(true);
      expect([...svg.matchAll(/url\(([^)]*)\)/g)].every(([, target]) => target.startsWith('#'))).toBe(true);
    }
  });

  it('keeps every line of text inside its space', () => {
    for (const name of NAMES) {
      FRAMES.forEach((frame, i) => {
        const svg = draw(name, name, { frame: i });
        assertWellFormed(svg);
        for (const [, width] of svg.matchAll(/textLength="([\d.]+)"/g)) expect(Number(width)).toBeLessThanOrEqual(frame.name.width - 43);
        for (const text of svg.matchAll(/<text /g)) expect(svg.slice(text.index, text.index + 200)).toContain('textLength=');
      });
    }
  });
});

describe('fitting', () => {
  it('uses more lines only when that makes the letters bigger, and never spills', () => {
    const box = { width: 320, height: 80, maxLines: 3, maxSize: 56 };
    expect(fit('Lima', box).lines).toHaveLength(1);
    expect(fit('Petropavlovsk-Kamchatsky', box).lines.map((l) => l.text)).toEqual(['Petropavlovsk-', 'Kamchatsky']);
    for (const name of NAMES) {
      const { lines, size } = fit(name, box);
      expect(lines.length * size).toBeLessThanOrEqual(box.height + 0.01);
      for (const one of lines) expect(one.width).toBeLessThanOrEqual(box.width + 0.01);
    }
  });

  it('counts an accent as part of its letter', () => {
    expect(widthOf('e\u0301')).toBe(widthOf('e'));
    expect(widthOf('東')).toBeGreaterThan(widthOf('o'));
  });

  it('drops characters XML forbids', () => {
    expect(escapeXml('a\u0000b\u202ec\ud800<&>"\'')).toBe('abc&lt;&amp;&gt;&quot;&#39;');
  });
});

describe('choosing a picture', () => {
  const sceneOf = (text: string, lat = 45, isOcean = false) => sceneFor({ text, lat, isOcean }, secureRandom);

  it('shows only what the article mentions', () => {
    expect(sceneOf('Hallstatt lies between a lake and the mountains. The mountains are part of the Alps.')).toBe('mountain');
    expect(sceneOf('Fremantle is a port city. Its harbour serves the west coast.')).toBe('harbour');
    expect(sceneOf('Iquitos is reached only by river or air. The river floods the forest. The river is wide.', -3)).toBe('river');
    expect(sceneOf('The town is surrounded by rainforest and forest.', 2)).toBe('jungle');
    expect(sceneOf('A municipality known for its cheese.')).toBe('village');
    expect(sceneOf('')).toBe('village');
  });

  it('draws the sea for the sea, and no palms in the north', () => {
    for (let i = 0; i < 20; i++) expect(['reef', 'ocean']).toContain(sceneOf('', 5, true));
    expect(sceneOf('', -50, true)).toBe('ocean');
    expect(sceneOf('', 80, true)).toBe('ice');
    expect(sceneOf('An island in an archipelago.', 62)).toBe('harbour');
  });
});
