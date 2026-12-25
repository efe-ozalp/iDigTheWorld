import type { Random } from '../pick.js';
import type { Palette } from './palettes.js';

/** The pen. Everything on a sticker is flat ink with a dark outline, as a cheap offset press would print it. */
export interface Pen {
  p: Palette;
  random: Random;
}

const n = (value: number) => String(Math.round(value * 10) / 10);

/** Points as path data. */
export const poly = (points: readonly (readonly [number, number])[], close = true): string =>
  `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}${close ? 'Z' : ''}`;

/** Flat colour with no outline. */
export const flat = (d: string, fill: string, extra = ''): string => `<path d="${d}" fill="${fill}"${extra}/>`;

/**
 * Colour with an outline. The colour sits a hair off from the line, the way
 * the plates of a four-colour press never quite met.
 */
export const inked = (d: string, fill: string, ink: string, width = 4): string =>
  `<path d="${d}" fill="${fill}" transform="translate(1.6 1.2)"/><path d="${d}" fill="none" stroke="${ink}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`;

/** A line on its own. */
export const line = (d: string, ink: string, width = 3): string =>
  `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`;

/** Printed shade: a screen of dots, never a gradient. */
export const dots = (d: string, size: 's' | 'm' | 'l' = 'm'): string => `<path d="${d}" fill="url(#d${size})"/>`;

export const circle = (x: number, y: number, r: number): string =>
  `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;

export const box = (x: number, y: number, w: number, h: number): string => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;

/** The dot screens, in the sticker's own ink. */
export const screens = (ink: string): string =>
  (
    [
      ['s', 1.1],
      ['m', 1.8],
      ['l', 2.7],
    ] as const
  )
    .map(
      ([id, r]) =>
        `<pattern id="d${id}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="4" cy="4" r="${r}" fill="${ink}" fill-opacity=".42"/></pattern>`,
    )
    .join('');

/** Rays fanning out from the sun, right across the sky. */
export function rays(x: number, y: number, color: string, count = 14): string {
  const wedges: string[] = [];
  for (let i = 0; i < count; i++) {
    const from = (i / count) * Math.PI * 2;
    const to = from + Math.PI / count;
    wedges.push(poly([[x, y], [x + Math.cos(from) * 620, y + Math.sin(from) * 620], [x + Math.cos(to) * 620, y + Math.sin(to) * 620]]));
  }
  return flat(wedges.join(''), color);
}

export const sun = ({ p }: Pen, x: number, y: number, r: number): string => inked(circle(x, y, r), p.sun, p.ink, 4);

/** A cloud with a flat foot. */
export function cloud({ p }: Pen, x: number, y: number, s: number): string {
  const d = `M${n(x - 46 * s)} ${n(y)}a${n(17 * s)} ${n(17 * s)} 0 0 1 ${n(8 * s)} ${n(-31 * s)}a${n(27 * s)} ${n(27 * s)} 0 0 1 ${n(48 * s)} ${n(-9 * s)}a${n(21 * s)} ${n(21 * s)} 0 0 1 ${n(30 * s)} ${n(17 * s)}a${n(12 * s)} ${n(12 * s)} 0 0 1 ${n(6 * s)} ${n(23 * s)}Z`;
  return inked(d, p.foam, p.ink, 3.4);
}

/** Seabirds, as two strokes of a pen. */
export const birds = ({ p }: Pen, spots: readonly (readonly [number, number, number])[]): string =>
  line(
    spots.map(([x, y, s]) => `M${n(x - 13 * s)} ${n(y - 5 * s)}q${n(8 * s)} ${n(-6 * s)} ${n(13 * s)} ${n(5 * s)}q${n(5 * s)} ${n(-11 * s)} ${n(13 * s)} ${n(-5 * s)}`).join(''),
    p.ink,
    3,
  );

/** A fir, in three skirts. */
export function fir({ p }: Pen, x: number, foot: number, h: number): string {
  const w = h * 0.3;
  const skirt = (top: number, bottom: number, half: number): [number, number][] => [
    [x, foot - h * top],
    [x + w * half, foot - h * bottom],
    [x - w * half, foot - h * bottom],
  ];
  const parts = [skirt(0.62, 0.1, 1), skirt(0.82, 0.36, 0.78), skirt(1, 0.6, 0.54)];
  return (
    inked(box(x - h * 0.035, foot - h * 0.12, h * 0.07, h * 0.12), p.sandDark, p.ink, 2.6) +
    parts.map((points) => inked(poly(points), p.leaf, p.ink, 3) + flat(poly([points[0], points[1], [x + w * 0.1, points[1][1]]]), p.leafDark)).join('') +
    parts.map((points) => line(poly(points), p.ink, 3)).join('')
  );
}

/** A round-headed tree. */
export const tree = ({ p }: Pen, x: number, foot: number, h: number): string =>
  inked(box(x - h * 0.05, foot - h * 0.35, h * 0.1, h * 0.35), p.sandDark, p.ink, 2.6) +
  inked(circle(x, foot - h * 0.64, h * 0.34), p.leaf, p.ink, 3) +
  flat(`M${n(x + h * 0.32)} ${n(foot - h * 0.66)}a${n(h * 0.33)} ${n(h * 0.33)} 0 0 1 ${n(-h * 0.5)} ${n(h * 0.24)}q${n(h * 0.34)} ${n(h * 0.04)} ${n(h * 0.5)} ${n(-h * 0.24)}Z`, p.leafDark);

/** A palm that leans. */
export function palm({ p }: Pen, x: number, foot: number, h: number, lean: number): string {
  const tx = x + lean;
  const ty = foot - h;
  const w = h * 0.05;
  const trunk = `M${n(x - w)} ${n(foot)}Q${n(x - w + lean * 0.1)} ${n(foot - h * 0.55)} ${n(tx - w * 0.6)} ${n(ty)}L${n(tx + w * 0.6)} ${n(ty)}Q${n(x + w * 1.4 + lean * 0.16)} ${n(foot - h * 0.5)} ${n(x + w * 1.3)} ${n(foot)}Z`;
  const frond = (dx: number, dy: number, sag: number) =>
    `M${n(tx)} ${n(ty)}Q${n(tx + dx * 0.5)} ${n(ty + dy - sag)} ${n(tx + dx)} ${n(ty + dy)}Q${n(tx + dx * 0.55)} ${n(ty + dy * 0.5 - sag * 0.1)} ${n(tx)} ${n(ty + h * 0.03)}Z`;
  const r = h * 0.46;
  const fronds: [string, string][] = [
    [frond(-r * 0.62, r * 0.72, r * 0.5), p.leafDark],
    [frond(r * 0.66, r * 0.72, r * 0.5), p.leafDark],
    [frond(-r, r * 0.28, r * 0.52), p.leaf],
    [frond(r, r * 0.26, r * 0.52), p.leaf],
    [frond(-r * 0.68, -r * 0.34, r * 0.3), p.leaf],
    [frond(r * 0.72, -r * 0.36, r * 0.3), p.leafDark],
    [frond(r * 0.06, -r * 0.62, r * 0.02), p.leaf],
  ];
  const rings = [0.2, 0.38, 0.55, 0.7, 0.84].map((t) => {
    const cx = x + lean * t * t;
    return `M${n(cx - w * 0.7)} ${n(foot - h * t)}q${n(w * 0.8)} ${n(w * 0.7)} ${n(w * 1.7)} 0`;
  });
  return (
    inked(trunk, p.sandDark, p.ink, 3) +
    line(rings.join(''), p.ink, 2) +
    fronds.map(([d, fill]) => inked(d, fill, p.ink, 2.8)).join('') +
    inked(circle(tx - h * 0.03, ty + h * 0.05, h * 0.032) + circle(tx + h * 0.045, ty + h * 0.045, h * 0.032), p.sandDark, p.ink, 2.4)
  );
}

/** A boat with two sails. */
export function boat({ p }: Pen, x: number, y: number, s: number, sail = p.roof): string {
  return (
    inked(poly([[x - 4 * s, y - 12 * s], [x - 4 * s, y - 96 * s], [x - 50 * s, y - 16 * s]]), p.foam, p.ink, 3) +
    inked(poly([[x + 3 * s, y - 12 * s], [x + 3 * s, y - 84 * s], [x + 38 * s, y - 14 * s]]), sail, p.ink, 3) +
    line(`M${n(x - 1 * s)} ${n(y - 102 * s)}V${n(y - 6 * s)}`, p.ink, 3.6) +
    inked(`M${n(x - 56 * s)} ${n(y - 8 * s)}H${n(x + 50 * s)}Q${n(x + 40 * s)} ${n(y + 14 * s)} ${n(x + 24 * s)} ${n(y + 14 * s)}H${n(x - 34 * s)}Q${n(x - 50 * s)} ${n(y + 12 * s)} ${n(x - 56 * s)} ${n(y - 8 * s)}Z`, p.wall, p.ink, 3.4) +
    line(`M${n(x - 50 * s)} ${n(y + 1 * s)}H${n(x + 45 * s)}`, p.roof, 4 * s)
  );
}

/** Rows of little wave crests between two heights. */
export function waves({ p, random }: Pen, top: number, bottom: number, color = p.foam): string {
  let d = '';
  for (let y = top; y < bottom; y += 19) {
    const near = (y - top) / Math.max(1, bottom - top);
    const w = 15 + near * 13;
    for (let x = random() * 60 - 20; x < 490; x += w * 2 + 34 + random() * 62) {
      d += `M${n(x)} ${n(y)}q${n(w / 2)} ${n(-6 - near * 4)} ${n(w)} 0q${n(w / 2)} ${n(-6 - near * 4)} ${n(w)} 0`;
    }
  }
  return line(d, color, 3.2);
}
