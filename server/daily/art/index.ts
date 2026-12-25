import type { Day } from '../../../shared/contracts.js';
import type { Random } from '../pick.js';
import { dots, inked, line, screens } from './draw.js';
import { FRAMES, ribbonShapes } from './frames.js';
import { PALETTES } from './palettes.js';
import { SCENES, type SceneName } from './scenes.js';
import { escapeXml, fit, tidy, widthOf } from './text.js';

export { sceneFor, type SceneName } from './scenes.js';

export interface StickerWords {
  place: string;
  /** Empty for open water. */
  country: string;
  day: Day;
}

interface Options extends StickerWords {
  scene: SceneName;
  random: Random;
  /** Which frame and inks to use. Chosen at random when left out. */
  frame?: number;
  palette?: number;
}

const FONT = "'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua','URW Palladio L',Georgia,'Noto Serif',serif";
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const oneOf = <T>(items: readonly T[], random: Random): T => items[Math.floor(random() * items.length)];

/**
 * Draws a day's sticker as an SVG file: one of the pictures, in one set of
 * inks, cut to one of the shapes, with the place on a ribbon and the country
 * and date at the foot. It holds no scripts and points at nothing outside
 * itself, and every word in it has been escaped.
 */
export function drawSticker({ place, country, day, scene, random, frame: frameNo, palette: paletteNo }: Options): string {
  const frame = frameNo === undefined ? oneOf(FRAMES, random) : FRAMES[frameNo];
  const p = paletteNo === undefined ? oneOf(PALETTES, random) : PALETTES[paletteNo];
  const picture = SCENES[scene];

  const name = tidy(place) || 'Somewhere';
  const land = tidy(country);
  const [year, month, date] = day.split('-').map(Number);
  const spokenDay = `${date} ${MONTHS[month - 1]} ${year}`;
  const printedDay = `${date} ${MONTHS[month - 1].slice(0, 3).toUpperCase()} ${year}`;

  /** One line of words that can never be wider than it was planned to be. */
  const words = (text: string, y: number, size: number, width: number, fill: string, extra = '') =>
    `<text x="240" y="${y.toFixed(1)}" font-size="${size.toFixed(1)}" textLength="${width.toFixed(1)}" lengthAdjust="spacingAndGlyphs" fill="${fill}"${extra}>${escapeXml(text)}</text>`;

  // The name, as large as its ribbon allows.
  const fitted = fit(name, { width: frame.name.width - 44, height: frame.name.height - 20, maxLines: 3, maxSize: frame.name.size });
  const leading = fitted.size * 1.04;
  const height = Math.max(leading * fitted.lines.length + 20, 58);
  const { band, tails, folds } = ribbonShapes(frame, height);
  const firstBaseline = frame.name.y - (leading * (fitted.lines.length - 1)) / 2 + fitted.size * 0.33;
  /** A drop shadow in solid ink. Shallower under small letters, which it would clog. */
  const shadow = Math.min(2.2, fitted.size * 0.045);
  const nameLines = (dx: number, dy: number, fill: string) =>
    `<g transform="translate(${dx.toFixed(1)} ${dy.toFixed(1)})">${fitted.lines.map((one, i) => words(one.text, firstBaseline + i * leading, fitted.size, one.width, fill)).join('')}</g>`;

  // The country and the date, in small spaced capitals.
  const small = (text: string, box: { y: number; width: number }, max: number) => {
    const spaced = 1.16;
    const size = Math.min(max, box.width / (widthOf(text) * spaced));
    // Joined scripts come apart when they are spaced out, so only separate letters are.
    const separate = !/[^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Common}]/u.test(text);
    return words(text, box.y, size, widthOf(text) * size * (separate ? spaced : 1.02), p.panelText, separate ? ' letter-spacing="1"' : '');
  };
  // A city that is its own country has said it already.
  const repeated = land.toLocaleLowerCase('en') === name.toLocaleLowerCase('en');
  const under = repeated ? 'HERE I SURFACED' : (land || 'Open ocean').toLocaleUpperCase('en');

  const turn = frame.name.tilt ? ` transform="rotate(${frame.name.tilt} 240 ${frame.name.y})"` : '';
  const cut = `<path d="${frame.paper ?? frame.shape}"/><path d="${band + tails}"${turn}/>`;
  const [scale, dx, dy] = frame.scene;
  const inkLine = `stroke="${p.ink}" stroke-width="4" stroke-linejoin="round"`;

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480" width="480" height="480" role="img" aria-labelledby="t d">',
    `<title id="t">${escapeXml(`Sticker: ${name}${land && !repeated ? `, ${land}` : ''}`)}</title>`,
    `<desc id="d">${escapeXml(`${frame.alt} showing ${picture.alt}, for ${spokenDay}.`)}</desc>`,
    `<defs><clipPath id="c"><path d="${frame.shape}"/></clipPath>${screens(p.ink)}</defs>`,
    // The die-cut edge: white paper all round, with a hair of shadow so it shows on a white page.
    `<g stroke-linejoin="round"><g fill="#c9bfa6" stroke="#c9bfa6" stroke-width="${frame.paper ? 9 : 31}">${cut}</g>`,
    `<g fill="#fff" stroke="#fff" stroke-width="${frame.paper ? 6 : 27}">${cut}</g></g>`,
    `<g clip-path="url(#c)"><g transform="translate(${dx} ${dy}) scale(${scale})">${picture.draw({ p, random })}</g>`,
    inked(`M-20 ${frame.foot}H500V500H-20Z`, p.panel, p.ink, 4),
    // A printed rim: a band of colour with a fine line inside it.
    (frame.rim
      ? `<path d="${frame.shape + frame.rim}" fill="${p.panel}" fill-rule="evenodd"/>${line(frame.rim, p.panelText, 3)}`
      : `<path d="${frame.shape}" fill="none" stroke="${p.panelText}" stroke-width="21"/><path d="${frame.shape}" fill="none" stroke="${p.panel}" stroke-width="15"/>`) + '</g>',
    line(frame.shape, p.ink, 4),
    `<g font-family="${FONT}" font-weight="700" text-anchor="middle">`,
    small(under, frame.country, 22),
    small(printedDay, frame.date, 16.5),
    `<g${turn}>`,
    tails && `<path d="${tails}" fill="${p.ribbonDark}" ${inkLine}/><path d="${folds}" fill="${p.ink}" ${inkLine}/>`,
    `<path d="${band}" fill="${p.ribbon}" ${inkLine}/>`,
    dots(`M${240 - frame.name.width / 2} ${frame.name.y + height / 2 - 9}h${frame.name.width}v9h${-frame.name.width}Z`, 's'),
    line(`M${240 - frame.name.width / 2 + 7} ${frame.name.y - height / 2 + 7}h${frame.name.width - 14}M${240 - frame.name.width / 2 + 7} ${frame.name.y + height / 2 - 7}h${frame.name.width - 14}`, p.ribbonText, 1.6),
    nameLines(shadow, shadow * 1.2, p.ribbonDark),
    nameLines(0, 0, p.ribbonText),
    '</g></g>',
    '</svg>',
  ]
    .filter(Boolean)
    .join('');
}
