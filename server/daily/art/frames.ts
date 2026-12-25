import { box, circle, poly } from './draw.js';

/** The outline a sticker is cut to, and where everything goes inside it. */
export interface Frame {
  /** For the text alternative: "A round sticker". */
  alt: string;
  /** The printed area. */
  shape: string;
  /** Where the fine printed line runs, when it does not simply follow the outline. */
  rim?: string;
  /** The edge of the paper, when it is more than an even border round the print. */
  paper?: string;
  /** How the 480 by 480 picture is placed: scale, then across and down. */
  scene: readonly [number, number, number];
  /** The name's ribbon: its middle, its width, the tallest it may be, and the biggest letters. */
  name: { y: number; width: number; height: number; size: number; tilt: number; tails: boolean };
  /** Where the solid foot of the sticker begins. */
  foot: number;
  country: { y: number; width: number };
  date: { y: number; width: number };
}

const ring = (count: number, at: (angle: number, i: number) => readonly [number, number]) =>
  Array.from({ length: count }, (_, i) => at((i / count) * Math.PI * 2 - Math.PI / 2, i));

/** A round badge with a scalloped rim. */
function scallops(cx: number, cy: number, r: number, count: number): string {
  const points = ring(count, (a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  const bump = ((Math.PI * r) / count) * 1.04;
  return points
    .map(([x, y], i) => {
      const [nx, ny] = points[(i + 1) % count];
      return `${i === 0 ? `M${x.toFixed(1)} ${y.toFixed(1)}` : ''}A${bump.toFixed(1)} ${bump.toFixed(1)} 0 0 1 ${nx.toFixed(1)} ${ny.toFixed(1)}`;
    })
    .join('')
    .concat('Z');
}

/** Paper with bites out of every edge, like a postage stamp torn from its sheet. */
function perforated(x: number, y: number, w: number, h: number, step: number): string {
  const across = Math.round(w / step);
  const down = Math.round(h / step);
  const sx = w / across;
  const sy = h / down;
  const r = step * 0.27;
  let d = `M${x} ${y}`;
  for (let i = 0; i < across; i++) d += `h${(sx / 2 - r).toFixed(2)}a${r} ${r} 0 0 0 ${2 * r} 0h${(sx / 2 - r).toFixed(2)}`;
  for (let i = 0; i < down; i++) d += `v${(sy / 2 - r).toFixed(2)}a${r} ${r} 0 0 0 0 ${2 * r}v${(sy / 2 - r).toFixed(2)}`;
  for (let i = 0; i < across; i++) d += `h${(r - sx / 2).toFixed(2)}a${r} ${r} 0 0 0 ${-2 * r} 0h${(r - sx / 2).toFixed(2)}`;
  for (let i = 0; i < down; i++) d += `v${(r - sy / 2).toFixed(2)}a${r} ${r} 0 0 0 0 ${-2 * r}v${(r - sy / 2).toFixed(2)}`;
  return `${d}Z`;
}

const ribbon = { y: 306, width: 372, height: 100, size: 56, tilt: -3, tails: true };
const plate = { y: 308, width: 300, height: 100, size: 54, tilt: 0, tails: false };

export const FRAMES: readonly Frame[] = [
  {
    alt: 'A round sticker',
    shape: circle(240, 238, 194),
    scene: [1, 0, -14],
    name: ribbon,
    foot: 310,
    country: { y: 383, width: 214 },
    date: { y: 405, width: 150 },
  },
  {
    alt: 'A round sticker with a scalloped edge',
    shape: scallops(240, 238, 192, 22),
    rim: circle(240, 238, 180),
    scene: [1, 0, -14],
    name: { ...ribbon, height: 86 },
    foot: 310,
    country: { y: 380, width: 190 },
    date: { y: 401, width: 132 },
  },
  {
    alt: 'A sticker shaped like an arched window',
    shape: 'M66 436V214A174 174 0 0 1 414 214V436Z',
    scene: [1, 0, -4],
    name: { ...ribbon, tilt: 0, y: 316 },
    foot: 320,
    country: { y: 392, width: 300 },
    date: { y: 416, width: 220 },
  },
  {
    alt: 'A sticker shaped like a shield',
    shape: 'M240 34C290 62 350 66 408 50C402 92 432 120 432 186C432 320 356 402 240 450C124 402 48 320 48 186C48 120 78 92 72 50C130 66 190 62 240 34Z',
    scene: [1, 0, -8],
    name: { ...ribbon, y: 292, tilt: -2 },
    foot: 296,
    country: { y: 369, width: 226 },
    date: { y: 391, width: 150 },
  },
  {
    alt: 'A sticker made to look like a postage stamp',
    shape: box(84, 50, 312, 376),
    paper: perforated(56, 22, 368, 432, 23),
    scene: [1, 0, -8],
    name: { ...plate, width: 312 },
    foot: 312,
    country: { y: 384, width: 270 },
    date: { y: 407, width: 200 },
  },
  {
    alt: 'A sticker shaped like an old travel ticket',
    shape: 'M56 88H424A28 28 0 0 0 452 116V372A28 28 0 0 0 424 400H56A28 28 0 0 0 28 372V116A28 28 0 0 0 56 88Z',
    scene: [0.82, 43, 22],
    name: { y: 294, width: 424, height: 88, size: 58, tilt: 0, tails: false },
    foot: 298,
    country: { y: 360, width: 340 },
    date: { y: 382, width: 240 },
  },
  {
    alt: 'An oval sticker',
    shape: 'M18 242A222 170 0 1 1 462 242A222 170 0 1 1 18 242Z',
    scene: [0.9, 24, 10],
    name: { y: 298, width: 384, height: 74, size: 54, tilt: -2, tails: true },
    foot: 300,
    country: { y: 362, width: 250 },
    date: { y: 384, width: 170 },
  },
  {
    alt: 'A six-sided sticker',
    shape: 'M250 33L413 126Q424 132 424 145V331Q424 344 413 350L250 443Q240 449 230 443L67 350Q56 344 56 331V145Q56 132 67 126L230 33Q240 27 250 33Z',
    scene: [1, 0, -8],
    name: { ...ribbon, y: 304, tilt: -3 },
    foot: 308,
    country: { y: 380, width: 200 },
    date: { y: 402, width: 134 },
  },
  {
    alt: 'A sticker shaped like a luggage label',
    shape: `M136 34H344L404 94V432Q404 440 396 440H84Q76 440 76 432V94Z`,
    scene: [1, 0, 0],
    name: { ...plate, width: 328, y: 318 },
    foot: 322,
    country: { y: 394, width: 290 },
    date: { y: 418, width: 210 },
  },
];

/** The ribbon's own outline: a band with two folded tails, or a plain plate. */
export function ribbonShapes(frame: Frame, height: number): { band: string; tails: string; folds: string } {
  const { y, width, tails } = frame.name;
  const left = 240 - width / 2;
  const right = 240 + width / 2;
  const top = y - height / 2;
  const foot = y + height / 2;
  const band = poly([[left, top], [right, top], [right, foot], [left, foot]]);
  if (!tails) return { band, tails: '', folds: '' };
  const drop = 13;
  const out = 32;
  const inn = 24;
  const tail = (edge: number, side: 1 | -1) =>
    poly([[edge - side * inn, top + drop], [edge + side * out, top + drop], [edge + side * (out - 15), y + drop], [edge + side * out, foot + drop], [edge - side * inn, foot + drop]]);
  const fold = (edge: number, side: 1 | -1) => poly([[edge, foot], [edge - side * inn, foot], [edge - side * inn, foot + drop]]);
  return { band, tails: tail(left, -1) + tail(right, 1), folds: fold(left, -1) + fold(right, 1) };
}
