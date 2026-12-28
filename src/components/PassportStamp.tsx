import type { ReactNode } from 'react';
import type { Stamp } from '../../shared/contracts';
import { t } from '../i18n';

/**
 * One visa, stamped in ink: a country's, or a sea's. Its shape, ink, wording and
 * tilt come from its id, so a country always stamps the same way. The sea has
 * shapes of its own.
 */

const LAND_INKS = ['#a3241c', '#1f6b3a', '#5a2d82', '#33302c', '#83500f', '#1d3f8f'];
const SEA_INKS = ['#1a5fa8', '#0c6d78', '#24407f'];

/** A steady number from a text (FNV-1a), so the same country always gives the same stamp. */
function numberFrom(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  // Mixed once more: without this, ids that differ only in the last digit would look alike.
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return (hash ^ (hash >>> 13)) >>> 0;
}

/** A line of waves, `y` down, between two edges. */
const waves = (from: number, to: number, y: number) =>
  `M${from} ${y}${Array.from({ length: Math.round((to - from) / 16) }, (_, i) => `q4 ${i % 2 ? 6 : -6} 8 0t8 0`).join('')}`;

/** A circle with a scalloped edge, like a ripple. */
const scallops = Array.from({ length: 24 }, (_, i) => {
  const at = (turn: number, r: number) => {
    const angle = (turn / 24) * 2 * Math.PI;
    return `${(100 + r * Math.cos(angle)).toFixed(1)} ${(80 + r * Math.sin(angle)).toFixed(1)}`;
  };
  return `${i === 0 ? `M${at(0, 72)}` : ''}Q${at(i + 0.5, 82)} ${at(i + 1, 72)}`;
}).join('');

interface Shape {
  frame: ReactNode;
  /** Room for the name at the middle, and for the small lines above and below it. */
  wide: number;
  narrow: number;
  /** How far the small lines sit from the middle. */
  reach: number;
}

const LAND_SHAPES: Shape[] = [
  {
    frame: (
      <>
        <circle cx="100" cy="80" r="75" strokeWidth="3.5" />
        <circle cx="100" cy="80" r="68" strokeWidth="1.2" />
      </>
    ),
    wide: 118, narrow: 84, reach: 38,
  },
  {
    frame: (
      <>
        <rect x="10" y="22" width="180" height="116" rx="5" strokeWidth="3.5" />
        <path d="M18 48h164M18 112h164" strokeWidth="1.4" />
      </>
    ),
    wide: 158, narrow: 156, reach: 41,
  },
  {
    frame: (
      <>
        <ellipse cx="100" cy="80" rx="93" ry="63" strokeWidth="3.5" />
        <ellipse cx="100" cy="80" rx="86" ry="56" strokeWidth="1.2" strokeDasharray="3 3" />
      </>
    ),
    wide: 146, narrow: 92, reach: 34,
  },
  {
    frame: (
      <>
        <path d="M52 10h96l46 70-46 70H52L6 80z" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M56 18h88l41 62-41 62H56L15 80z" strokeWidth="1.2" strokeLinejoin="round" />
      </>
    ),
    wide: 142, narrow: 104, reach: 40,
  },
  {
    frame: (
      <>
        <path d="M30 14h140l18 18v96l-18 18H30l-18-18V32z" strokeWidth="3.5" />
        <path d="M20 80h8M172 80h8" strokeWidth="3" />
      </>
    ),
    wide: 122, narrow: 142, reach: 42,
  },
];

const SEA_SHAPES: Shape[] = [
  {
    frame: (
      <>
        <path d={scallops} strokeWidth="3" />
        <circle cx="100" cy="80" r="66" strokeWidth="1.2" />
        <path d={waves(68, 132, 134)} strokeWidth="1.8" />
      </>
    ),
    wide: 116, narrow: 82, reach: 36,
  },
  {
    frame: (
      <>
        {/* A ship's wheel */}
        <circle cx="100" cy="80" r="64" strokeWidth="4" />
        {Array.from({ length: 8 }, (_, i) => (
          <path key={i} d="M100 14V3" strokeWidth="6" strokeLinecap="round" transform={`rotate(${i * 45} 100 80)`} />
        ))}
        <circle cx="100" cy="80" r="57" strokeWidth="1.2" />
      </>
    ),
    wide: 102, narrow: 74, reach: 32,
  },
  {
    frame: (
      <>
        <path d={waves(12, 188, 18)} strokeWidth="3" />
        <path d={waves(12, 188, 26)} strokeWidth="1.4" />
        <path d={waves(12, 188, 134)} strokeWidth="1.4" />
        <path d={waves(12, 188, 142)} strokeWidth="3" />
      </>
    ),
    wide: 168, narrow: 150, reach: 39,
  },
];

/** A long name on two or three lines, broken where the longest line comes out shortest. */
function inLines(name: string): string[] {
  const words = name.split(' ');
  const breakInto = (from: number, count: number): string[] => {
    if (count === 1) return [words.slice(from).join(' ')];
    const ways = Array.from({ length: words.length - from - count + 1 }, (_, i) => [
      words.slice(from, from + i + 1).join(' '),
      ...breakInto(from + i + 1, count - 1),
    ]);
    const longest = (lines: string[]) => Math.max(...lines.map((line) => line.length));
    return ways.reduce((best, way) => (longest(way) < longest(best) ? way : best));
  };
  return breakInto(0, Math.min(words.length, name.length <= 10 ? 1 : name.length <= 24 ? 2 : 3));
}

/** The largest size at which a line of capitals fits, up to a limit. */
const fit = (line: string, width: number, most: number) => Math.max(6, Math.min(most, width / (line.length * 0.72)));

/** What an officer's stamp says over the country's name. */
const LAND_WORDS = ['passport.stamp.visa', 'passport.stamp.admitted', 'passport.stamp.entry', 'passport.stamp.arrived'] as const;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const inkDate = (day: string) => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ''} ${day.slice(0, 4)}`;

/** "2026-12-24" as "24 December 2026". */
export const longDate = (day: string): string => {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

export default function PassportStamp({ stamp }: { stamp: Stamp }) {
  const number = numberFrom(stamp.id);
  const pick = <T,>(from: readonly T[], shift: number): T => from[(number >>> shift) % from.length];
  const ink = pick(stamp.isOcean ? SEA_INKS : LAND_INKS, 5);
  const tilt = ((number >>> 9) % 25) - 12;
  const shift = { x: ((number >>> 14) % 9) - 4, y: ((number >>> 18) % 9) - 4 };

  const name = inLines(stamp.name.toLocaleUpperCase('en'));
  const above = t(stamp.isOcean ? 'passport.stamp.sea' : pick(LAND_WORDS, 22)).toLocaleUpperCase('en');
  const sizeIn = (width: number) => Math.min(...name.map((line) => fit(line, width, [34, 24, 18][name.length - 1])));
  // A long name goes on one of the wider stamps, where it can still be read.
  const shapes = stamp.isOcean ? SEA_SHAPES : LAND_SHAPES;
  const readable = shapes.filter((shape) => sizeIn(shape.wide) >= 14 && fit(above, shape.narrow, 13) >= 8.5);
  const widest = shapes.filter((shape) => shape.wide === Math.max(...shapes.map((each) => each.wide)));
  const { frame, wide, narrow, reach } = pick(readable.length > 0 ? readable : widest, 0);
  const size = sizeIn(wide);
  const print = (
    <g fill="none" stroke="currentColor">
      {frame}
      <g fill="currentColor" stroke="none" textAnchor="middle" className="passport-stamp__text">
        <text x="100" y={80 - reach + 4} fontSize={fit(above, narrow, 13)} letterSpacing="1">
          {above}
        </text>
        {name.map((line, i) => (
          <text key={i} x="100" y={80 + size * 0.36 + (i - (name.length - 1) / 2) * size * 1.02} fontSize={size}>
            {line}
          </text>
        ))}
        <text x="100" y={80 + reach + 4} fontSize="13.5" className="passport-stamp__date">
          {inkDate(stamp.firstVisit)}
        </text>
      </g>
    </g>
  );

  return (
    <svg
      className="passport-stamp"
      viewBox="0 0 200 160"
      role="img"
      aria-label={t(stamp.visits > 1 ? 'passport.stamp.again' : 'passport.stamp', { place: stamp.name, date: longDate(stamp.firstVisit) })}
      style={{ color: ink, transform: `translate(${shift.x}%, ${shift.y}%) rotate(${tilt}deg)` }}
    >
      <g filter="url(#passport-ink)">
        {/* Been here more than once: a fainter print under the first, as if the officer stamped it again. */}
        {stamp.visits > 1 && (
          <g opacity="0.24" transform="translate(9 6) rotate(6 100 80)" aria-hidden="true">
            {print}
          </g>
        )}
        {print}
      </g>
    </svg>
  );
}

/** Makes the ink uneven, as if pressed by hand. Drawn once, for every stamp to refer to. */
export function InkFilter() {
  return (
    <svg className="passport__ink" aria-hidden="true">
      <filter id="passport-ink" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="4" result="wobble" />
        <feDisplacementMap in="SourceGraphic" in2="wobble" scale="2.4" result="edges" />
        <feTurbulence type="fractalNoise" baseFrequency="0.45" numOctaves="2" seed="9" />
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.6 2.35" result="grain" />
        <feComposite in="edges" in2="grain" operator="in" />
      </filter>
    </svg>
  );
}
