import type { Random } from '../pick.js';
import { birds, boat, box, circle, cloud, dots, fir, flat, inked, line, palm, poly, rays, sun, tree, waves, type Pen } from './draw.js';

/**
 * The little pictures. Each fills a 480 by 480 square: the horizon is near 285,
 * whatever matters stays between 80 and 300 down and 100 and 380 across, and
 * everything below about 330 ends up behind the name.
 */
export interface Scene {
  /** For the text alternative: "Mountains with snow on top". */
  alt: string;
  draw(pen: Pen): string;
}

type Point = [number, number];

const sky = (pen: Pen, x: number, y: number): string => flat(box(-20, -20, 520, 520), pen.p.sky) + rays(x, y, pen.p.glow);

/** Rolling ground from one side to the other. */
const hill = (y: number, a: number, b: number): string => `M-20 ${y}C90 ${y - a} 170 ${y - a} 250 ${y}S410 ${y + b} 500 ${y - b}V500H-20Z`;

const sea = ({ p }: Pen, y: number): string => inked(`M-20 ${y}H500V500H-20Z`, p.water, p.ink, 4);

/** A mountain with a snowcap, lit from the left. */
function peak({ p }: Pen, x: number, top: number, foot: number, half: number, fill: string, snow = 0.32): string {
  const h = foot - top;
  const at = (side: number, t: number): Point => [x + side * half * t, top + h * t];
  const body: Point[] = [[x, top], at(1, 0.34), [x + half * 0.42, top + h * 0.46], at(1, 1), at(-1, 1), [x - half * 0.5, top + h * 0.44], at(-1, 0.3)];
  const shade: Point[] = [[x, top], at(1, 0.34), [x + half * 0.42, top + h * 0.46], at(1, 1), [x + half * 0.22, foot], [x + half * 0.05, top + h * 0.6], [x + half * 0.16, top + h * 0.4]];
  const s = snow;
  const cap: Point[] = [[x, top], at(1, s), [x + half * s * 0.55, top + h * s * 0.82], [x + half * s * 0.28, top + h * s * 1.28], [x - half * s * 0.05, top + h * s * 0.86], [x - half * s * 0.42, top + h * s * 1.22], [x - half * s * 0.62, top + h * s * 0.86], at(-1, s * 0.96)];
  return inked(poly(body), fill, p.ink, 4.4) + dots(poly(shade), 'l') + (snow ? inked(poly(cap), p.foam, p.ink, 3.4) : '') + line(poly(body), p.ink, 4.4);
}

const mountain: Scene = {
  alt: 'mountains with snow on their tops',
  draw(pen) {
    const { p } = pen;
    return (
      sky(pen, 326, 124) +
      sun(pen, 326, 124, 38) +
      peak(pen, 118, 158, 330, 150, p.far, 0.26) +
      peak(pen, 372, 178, 330, 140, p.far, 0.24) +
      peak(pen, 236, 84, 340, 168, p.rock) +
      inked(hill(306, 34, 14), p.mid, p.ink, 4) +
      [70, 104, 134].map((x, i) => fir(pen, x, 330 + i * 4, 74 - i * 9)).join('') +
      [352, 384, 418].map((x, i) => fir(pen, x, 330 - i * 2, 58 + i * 10)).join('')
    );
  },
};

const volcano: Scene = {
  alt: 'a smoking volcano',
  draw(pen) {
    const { p } = pen;
    const cone = 'M44 334C130 312 172 220 204 146L276 146C308 220 350 312 436 334Z';
    return (
      sky(pen, 240, 120) +
      inked('M236 142c-36-10-34-46-8-50c-12-32 34-52 50-24c26-16 54 10 38 32c24 14 6 46-20 38c-10 12-40 14-60 4Z', p.foam, p.ink, 3.8) +
      dots('M296 138c26 8 44-24 20-38c14-20-6-40-24-36c14 18 8 34 4 40c10 10 6 28 0 34Z', 'm') +
      inked(cone, p.near, p.ink, 4.4) +
      dots('M276 146C308 220 350 312 436 334H286C300 280 262 210 254 146Z', 'l') +
      inked('M204 146L276 146L286 172L268 186L262 232L246 196L232 256L222 190L206 200L194 170Z', p.sun, p.ink, 3.4) +
      inked('M204 146Q240 132 276 146Q240 160 204 146Z', p.roof, p.ink, 3.4) +
      line('M150 104q8-14 0-26M338 116q10-10 4-24', p.roof, 5) +
      inked(hill(322, 26, 10), p.mid, p.ink, 4) +
      [74, 402].map((x) => tree(pen, x, 338, 62)).join('')
    );
  },
};

const harbour: Scene = {
  alt: 'sailing boats in a harbour',
  draw(pen) {
    const { p, random } = pen;
    const colors = [p.wall, p.roof, p.sand, p.foam, p.sun, p.far];
    let houses = '';
    let x = 40;
    let last = -1;
    while (x < 440) {
      const w = 30 + Math.floor(random() * 3) * 7;
      const h = 48 + Math.floor(random() * 5) * 11;
      let pick = Math.floor(random() * colors.length);
      if (pick === last) pick = (pick + 1) % colors.length;
      last = pick;
      const top = 226 - h;
      const windows = Array.from({ length: Math.floor((h - 12) / 22) }, (_, i) => box(x + w * 0.2, top + 12 + i * 21, 6, 9) + box(x + w * 0.62, top + 12 + i * 21, 6, 9)).join('');
      houses +=
        inked(poly([[x, 232], [x, top], [x + w / 2, top - 17], [x + w, top], [x + w, 232]]), colors[pick], p.ink, 3) +
        flat(windows, p.ink);
      x += w;
    }
    return (
      sky(pen, 158, 104) +
      sun(pen, 158, 104, 32) +
      cloud(pen, 318, 112, 0.72) +
      inked('M-20 232V194C60 150 120 176 180 166S330 130 500 186V232Z', p.far, p.ink, 4) +
      houses +
      sea(pen, 228) +
      dots('M-20 230H500V246H-20Z', 'l') +
      waves(pen, 262, 340) +
      boat(pen, 162, 272, 0.92) +
      boat(pen, 306, 282, 1.08, p.sun)
    );
  },
};

const desert: Scene = {
  alt: 'sand dunes under a big sun',
  draw(pen) {
    const { p } = pen;
    return (
      sky(pen, 250, 150) +
      sun(pen, 250, 146, 62) +
      inked('M-20 250C60 214 110 196 158 206C220 220 250 258 330 232C390 214 440 216 500 236V500H-20Z', p.sandDark, p.ink, 4) +
      inked('M-20 300C70 292 150 214 216 206C230 204 240 210 236 220C226 250 300 290 500 286V500H-20Z', p.sand, p.ink, 4.4) +
      dots('M216 206C230 204 240 210 236 220C226 250 300 290 500 286V500H180C250 380 180 280 216 206Z', 'l') +
      inked('M-20 352C90 318 210 316 300 330S440 346 500 322V500H-20Z', p.sandDark, p.ink, 4) +
      line('M60 306q34-10 64-32M88 322q40-14 66-36M300 268q40 14 90 12M330 288q40 8 80 4', p.ink, 2.6) +
      palm(pen, 366, 292, 96, -14) +
      palm(pen, 398, 298, 74, 14)
    );
  },
};

const forest: Scene = {
  alt: 'a forest of firs',
  draw(pen) {
    const { p } = pen;
    const row = (y: number, h: number, xs: number[]) => xs.map((x, i) => fir(pen, x, y, h * (i % 2 ? 0.86 : 1.06))).join('');
    return (
      sky(pen, 240, 130) +
      sun(pen, 240, 126, 50) +
      inked('M-20 260C60 200 130 204 200 226S360 190 500 232V500H-20Z', p.far, p.ink, 4) +
      inked(hill(272, 20, 10), p.mid, p.ink, 4) +
      row(292, 122, [66, 118, 164, 316, 362, 414]) +
      birds(pen, [[196, 92, 0.9], [294, 84, 0.7]]) +
      inked(hill(300, 14, 8), p.near, p.ink, 4) +
      row(346, 178, [36, 98, 384, 444]) +
      row(340, 96, [160, 322])
    );
  },
};

const jungle: Scene = {
  alt: 'palms and broad leaves in a rainforest',
  draw(pen) {
    const { p } = pen;
    const leaf = (x: number, y: number, angle: number, s: number, fill: string) =>
      `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${s})">${inked('M0 0C-42 -30 -40 -96 0 -140C40 -96 42 -30 0 0Z', fill, p.ink, 3.6 / s)}${line('M0 -4V-126M0 -34L-22 -54M0 -34L22 -54M0 -62L-24 -84M0 -62L24 -84M0 -92L-16 -108M0 -92L16 -108', p.ink, 2.6 / s)}</g>`;
    return (
      sky(pen, 240, 150) +
      sun(pen, 240, 150, 56) +
      inked('M-20 262C40 210 90 236 140 214S260 236 320 210S430 226 500 206V500H-20Z', p.far, p.ink, 4) +
      inked(hill(284, 24, 12), p.mid, p.ink, 4) +
      palm(pen, 128, 318, 182, 26) +
      palm(pen, 352, 318, 200, -24) +
      palm(pen, 250, 316, 104, 10) +
      leaf(66, 372, -34, 1.02, p.leaf) +
      leaf(122, 384, 6, 0.9, p.leafDark) +
      leaf(414, 372, 34, 1.02, p.leafDark) +
      leaf(352, 386, -8, 0.9, p.leaf)
    );
  },
};

const island: Scene = {
  alt: 'a small island with palms',
  draw(pen) {
    const { p } = pen;
    return (
      sky(pen, 330, 122) +
      sun(pen, 330, 122, 38) +
      cloud(pen, 158, 124, 0.66) +
      sea(pen, 252) +
      dots('M-20 254H500V274H-20Z', 'l') +
      inked('M92 316C120 262 186 238 246 240C316 242 366 270 392 316Z', p.sand, p.ink, 4.2) +
      dots('M246 240C316 242 366 270 392 316H280C300 290 286 256 246 240Z', 'm') +
      inked('M146 268C170 232 214 226 244 232C280 224 324 240 340 272C300 256 268 268 244 260C214 270 180 256 146 268Z', p.leaf, p.ink, 3.6) +
      palm(pen, 214, 258, 150, -34) +
      palm(pen, 262, 258, 124, 32) +
      inked('M74 318C140 302 340 302 410 318C430 330 300 334 240 334S52 330 74 318Z', p.foam, p.ink, 3.4) +
      waves(pen, 346, 420)
    );
  },
};

const city: Scene = {
  alt: 'a city skyline',
  draw(pen) {
    const { p, random } = pen;
    const colors = [p.wall, p.far, p.mid, p.sand, p.foam, p.roof];
    const block = (x: number, w: number, h: number, fill: string, top: number): string => {
      const y = 320 - h;
      const roof =
        top < 0.25
          ? poly([[x + w * 0.2, y], [x + w * 0.2, y - 14], [x + w * 0.8, y - 14], [x + w * 0.8, y]])
          : top < 0.5
            ? poly([[x, y], [x + w / 2, y - 26], [x + w, y]])
            : top < 0.7
              ? `M${x} ${y}A${w / 2} ${w / 2} 0 0 1 ${x + w} ${y}Z`
              : '';
      let windows = '';
      for (let wy = y + 13; wy < 306; wy += 19) for (let wx = x + 9; wx < x + w - 9; wx += 14) if (random() < 0.86) windows += box(wx, wy, 7, 10);
      return (
        (roof ? inked(roof, fill === p.roof ? p.wall : p.roof, p.ink, 3.4) : '') +
        inked(box(x, y, w, h + 60), fill, p.ink, 3.8) +
        dots(box(x + w * 0.66, y, w * 0.34, h + 60), 'm') +
        flat(windows, fill === p.wall || fill === p.sand || fill === p.foam ? p.ink : p.sun)
      );
    };
    let out = sky(pen, 240, 214) + sun(pen, 240, 170, 74);
    // A row behind in one flat colour, then the buildings in front, tallest near the middle.
    let back = 'M-20 330V236';
    for (let x = -20; x < 500; x += 26) back += `H${x + 26}V${Math.round(236 - random() * 46)}`;
    out += inked(`${back}V330Z`, p.near, p.ink, 3.4);
    let last = -1;
    for (let x = 26; x < 440; ) {
      const w = 40 + Math.floor(random() * 3) * 8;
      const middle = 1 - Math.abs(x + w / 2 - 240) / 240;
      let pick = Math.floor(random() * colors.length);
      if (pick === last) pick = (pick + 1) % colors.length;
      last = pick;
      out += block(x, w, 62 + middle * 118 + random() * 34, colors[pick], random());
      x += w + 2;
    }
    return out + inked('M-20 316H500V500H-20Z', p.mid, p.ink, 4) + [40, 92, 150, 210, 272, 330, 388, 442].map((x) => tree(pen, x, 338, 44)).join('');
  },
};

const village: Scene = {
  alt: 'a small town among fields',
  draw(pen) {
    const { p, random } = pen;
    const house = (x: number, y: number, s: number, wall: string) =>
      inked(poly([[x - 26 * s, y], [x - 26 * s, y - 32 * s], [x + 26 * s, y - 32 * s], [x + 26 * s, y]]), wall, p.ink, 3.2) +
      dots(box(x + 6 * s, y - 32 * s, 20 * s, 32 * s), 'm') +
      inked(poly([[x - 33 * s, y - 31 * s], [x - 16 * s, y - 56 * s], [x + 16 * s, y - 56 * s], [x + 33 * s, y - 31 * s]]), p.roof, p.ink, 3.2) +
      inked(box(x - 6 * s, y - 20 * s, 12 * s, 20 * s), p.ribbonDark, p.ink, 2.4) +
      flat(box(x - 19 * s, y - 23 * s, 8 * s, 9 * s) + box(x + 11 * s, y - 23 * s, 8 * s, 9 * s), p.ink);
    const walls = [p.wall, p.foam, p.sand];
    const wall = () => walls[Math.floor(random() * walls.length)];
    return (
      sky(pen, 158, 108) +
      sun(pen, 158, 108, 34) +
      cloud(pen, 326, 112, 0.66) +
      `<g transform="translate(0 -36)">${
        inked('M-20 232C70 170 140 184 210 208S360 158 500 206V500H-20Z', p.far, p.ink, 4) +
        inked('M-20 262C90 214 200 226 270 250S420 236 500 222V500H-20Z', p.mid, p.ink, 4) +
        line('M36 262C80 246 130 240 176 244M60 280C110 262 160 256 200 258M330 262C380 256 430 248 476 240M340 282C390 274 440 266 490 256', p.ink, 2.6) +
        tree(pen, 150, 268, 66) +
        tree(pen, 338, 266, 72) +
        house(204, 274, 0.9, wall()) +
        house(284, 272, 0.96, wall()) +
        inked('M-20 300C100 276 210 284 300 296S430 290 500 280V500H-20Z', p.near, p.ink, 4) +
        house(118, 318, 1.16, wall()) +
        house(244, 322, 1.24, wall()) +
        house(370, 316, 1.16, wall()) +
        tree(pen, 180, 330, 62) +
        tree(pen, 308, 330, 66) +
        tree(pen, 432, 326, 78) +
        tree(pen, 54, 328, 78)
      }</g>`
    );
  },
};

const river: Scene = {
  alt: 'a river winding through green country',
  draw(pen) {
    const { p } = pen;
    const course = 'M226 232C290 240 330 250 300 264C262 280 150 274 128 298C100 330 220 340 260 372C290 398 200 440 160 500H470C480 440 470 390 390 350C330 322 330 316 350 300C378 278 350 240 262 230Z';
    return (
      sky(pen, 324, 120) +
      sun(pen, 324, 120, 36) +
      birds(pen, [[150, 106, 1], [190, 128, 0.7]]) +
      peak(pen, 150, 150, 260, 136, p.far, 0.28) +
      peak(pen, 300, 164, 260, 128, p.far, 0.24) +
      inked('M-20 236C80 216 160 230 240 230S400 214 500 232V500H-20Z', p.leaf, p.ink, 4) +
      inked(course, p.water, p.ink, 4.2) +
      line('M282 246q24 6 18 12M190 280q-30 8-26 18M236 318q34 12 52 30M330 330q30 16 44 34M210 262q20 0 34-6', p.foam, 3.4) +
      [[62, 292, 92], [96, 318, 100], [40, 330, 104]].map(([x, y, h]) => fir(pen, x, y, h)).join('') +
      [[410, 280, 74], [442, 306, 92], [398, 312, 84]].map(([x, y, h]) => tree(pen, x, y, h)).join('')
    );
  },
};

const waterfall: Scene = {
  alt: 'a waterfall between cliffs',
  draw(pen) {
    const { p } = pen;
    return (
      sky(pen, 240, 128) +
      sun(pen, 240, 122, 40) +
      inked('M-20 156C50 128 130 134 178 150V400H-20Z', p.near, p.ink, 4.4) +
      inked('M500 140C430 122 350 134 302 150V400H500Z', p.near, p.ink, 4.4) +
      dots('M112 140Q160 142 178 150V400H122C146 300 96 220 112 140Z', 'l') +
      line('M30 178q20 40 4 84M74 162q24 40 10 96M352 168q-14 50 6 92M402 156q20 50 0 110M446 160q10 40-4 90', p.ink, 3) +
      inked('M178 150C210 140 270 140 302 150C298 220 312 280 322 330H158C168 280 182 220 178 150Z', p.foam, p.ink, 4) +
      flat('M196 158C196 220 188 270 182 318H198C206 270 212 220 212 156ZM240 154C240 220 240 270 238 322H254C258 270 258 220 256 154ZM282 158C284 220 292 270 298 318H284C276 270 270 220 270 156Z', p.water) +
      inked('M178 152C200 138 280 138 302 152', 'none', p.ink, 4) +
      [[58, 148, 62], [98, 144, 70], [140, 148, 54], [340, 148, 54], [382, 142, 70], [424, 142, 62]].map(([x, y, h]) => fir(pen, x, y, h)).join('') +
      inked('M-20 334C60 318 120 330 160 318C200 304 280 304 320 318C370 330 430 318 500 334V500H-20Z', p.water, p.ink, 4.2) +
      inked('M150 326a18 18 0 0 1 30-14a22 22 0 0 1 38-4a24 24 0 0 1 42 0a22 22 0 0 1 40 6a18 18 0 0 1 30 14Z', p.foam, p.ink, 3.6)
    );
  },
};

const reef: Scene = {
  alt: 'fish over a coral reef',
  draw(pen) {
    const { p } = pen;
    const fish = (x: number, y: number, s: number, body: string, band: string, flip = 1) =>
      `<g transform="translate(${x} ${y}) scale(${s * flip} ${s})">${inked('M30 0L62 -26V26Z', band, p.ink, 3.6 / s)}${inked('M-54 0C-34 -38 14 -38 38 0C14 38 -34 38 -54 0Z', body, p.ink, 4 / s)}${flat('M-14 -27Q-4 0 -14 27L2 28Q12 0 2 -28Z', band)}${inked('M-6 -28Q12 -48 28 -26L18 -18Z', band, p.ink, 3 / s)}${flat(circle(-32, -7, 5), p.ink)}${line('M-46 8q8 4 14 0', p.ink, 2.6 / s)}</g>`;
    const coral = (x: number, y: number, s: number, fill: string) => {
      const d = 'M0 0V-34M0 -30Q-24 -34 -26 -62M0 -34Q22 -44 22 -74M-26 -50Q-42 -54 -42 -72M22 -56Q38 -60 40 -80M0 -34V-84';
      return `<g transform="translate(${x} ${y}) scale(${s})">${line(d, p.ink, 21)}${line(d, fill, 13)}</g>`;
    };
    const shafts = [70, 170, 290, 390].map((x, i) => poly([[x, -20], [x + 44, -20], [x + 10 - i * 14, 330], [x - 74 - i * 14, 330]])).join('');
    return (
      flat(box(-20, -20, 520, 520), p.water) +
      flat(shafts, p.sky, ' fill-opacity=".45"') +
      dots(box(-20, 250, 520, 250), 'l') +
      line([[120, 118, 7], [138, 92, 5], [352, 214, 6], [366, 190, 4], [128, 70, 4], [372, 168, 3]].map(([x, y, r]) => circle(x, y, r)).join(''), p.foam, 3) +
      fish(224, 142, 1.28, p.sun, p.roof) +
      fish(344, 116, 0.62, p.foam, p.ribbon) +
      fish(160, 214, 0.66, p.roof, p.foam, -1) +
      fish(300, 214, 0.74, p.sand, p.far, -1) +
      inked('M-20 292C60 256 110 280 170 276S300 248 360 272S450 270 500 256V500H-20Z', p.sand, p.ink, 4.2) +
      coral(92, 296, 1.1, p.roof) +
      coral(388, 292, 1.14, p.ribbon) +
      coral(196, 304, 0.62, p.sun) +
      coral(290, 296, 0.6, p.leaf)
    );
  },
};

const ocean: Scene = {
  alt: 'a whale in the open sea',
  draw(pen) {
    const { p } = pen;
    return (
      sky(pen, 142, 116) +
      sun(pen, 142, 116, 36) +
      cloud(pen, 340, 126, 0.62) +
      sea(pen, 206) +
      dots('M-20 208H500V226H-20Z', 'l') +
      boat(pen, 100, 222, 0.5) +
      // The tail stands up behind the back.
      inked('M352 268C376 240 380 216 372 192C352 192 334 180 330 162C352 158 372 166 382 182C390 164 408 154 430 156C428 176 412 190 394 192C402 224 398 250 392 278Z', p.whale, p.ink, 4.2) +
      inked('M132 292C128 230 172 190 236 188C304 186 350 224 372 292Z', p.whale, p.ink, 4.6) +
      inked('M132 292C131 270 136 250 146 236C176 262 214 276 262 292Z', p.foam, p.ink, 3.6) +
      line('M148 262q20 12 32 26M170 262q20 12 38 28', p.ink, 2.6) +
      dots('M286 196C334 216 358 250 372 292H300C322 258 312 222 286 196Z', 'l') +
      flat(circle(190, 246, 6), p.ink) +
      line('M176 234q14-10 28-2', p.ink, 3) +
      inked('M232 186C230 162 214 146 190 146C202 130 228 136 238 154C246 134 272 128 286 142C264 144 248 160 246 186Z', p.foam, p.ink, 3.6) +
      inked('M-20 292C10 274 34 274 60 292S112 310 140 292S192 274 220 292S272 310 300 292S352 274 380 292S432 310 460 292S490 280 500 286V500H-20Z', p.water, p.ink, 4.2)
    );
  },
};

const ice: Scene = {
  alt: 'icebergs under northern or southern lights',
  draw(pen) {
    const { p } = pen;
    const berg = (points: Point[], shade: Point[]) => inked(poly(points), p.foam, p.ink, 4.2) + flat(poly(shade), p.far) + dots(poly(shade), 's') + line(poly(points), p.ink, 4.2);
    return (
      flat(box(-20, -20, 520, 520), p.sky) +
      flat('M-20 150C60 60 130 190 220 100S380 40 500 110V60C400 0 320 20 230 56S80 40 -20 96Z', p.glow) +
      flat('M-20 206C80 130 160 226 250 158S400 120 500 170V138C400 84 330 112 250 124S90 116 -20 170Z', p.leaf, ' fill-opacity=".55"') +
      flat([[92, 92], [160, 66], [300, 84], [392, 78], [348, 132], [214, 82], [120, 146]].map(([x, y]) => `M${x} ${y - 7}l2 5l5 2l-5 2l-2 5l-2-5l-5-2l5-2Z`).join(''), p.sun) +
      sea(pen, 262) +
      dots('M-20 264H500V282H-20Z', 'l') +
      berg([[52, 292], [74, 236], [98, 246], [126, 204], [158, 292]], [[126, 204], [158, 292], [112, 292], [118, 250]]) +
      berg([[158, 310], [176, 210], [204, 222], [236, 128], [262, 160], [286, 146], [318, 230], [346, 238], [368, 310]], [[236, 128], [262, 160], [250, 226], [274, 310], [368, 310], [346, 238], [318, 230], [286, 146], [262, 160]]) +
      berg([[372, 296], [388, 244], [412, 226], [442, 296]], [[412, 226], [442, 296], [404, 296]]) +
      inked('M134 312C200 300 320 300 392 312C380 326 150 326 134 312Z', p.foam, p.ink, 3.2) +
      waves(pen, 344, 420)
    );
  },
};

const savanna: Scene = {
  alt: 'flat-topped trees on a grassy plain',
  draw(pen) {
    const { p } = pen;
    const acacia = (x: number, y: number, s: number) =>
      `<g transform="translate(${x} ${y}) scale(${s})">${inked('M-7 0C-4 -40 -8 -60 -40 -92L-32 -98C-12 -80 -2 -72 2 -60C6 -76 20 -88 42 -100L48 -92C20 -72 8 -44 9 0Z', p.sandDark, p.ink, 3.4 / s)}${inked('M-92 -98C-88 -126 -56 -122 -46 -132C-20 -150 20 -148 38 -134C60 -138 94 -124 96 -100C60 -90 -50 -88 -92 -98Z', p.leaf, p.ink, 4 / s)}${flat('M-84 -99C-40 -110 40 -108 90 -101C60 -92 -50 -90 -84 -99Z', p.leafDark)}</g>`;
    return (
      sky(pen, 240, 190) +
      sun(pen, 252, 190, 78) +
      birds(pen, [[116, 140, 0.9], [156, 122, 0.7], [372, 118, 0.8]]) +
      inked('M-20 262C100 240 200 250 280 254S430 244 500 256V500H-20Z', p.sandDark, p.ink, 4) +
      acacia(334, 292, 1.24) +
      acacia(128, 280, 0.82) +
      inked('M-20 296C100 276 220 290 320 286S440 292 500 280V500H-20Z', p.sand, p.ink, 4.2) +
      line(Array.from({ length: 13 }, (_, i) => `M${20 + i * 37} ${318 + (i % 3) * 9}q-6 -14 -12 -18m12 18q0 -16 2 -24m-2 24q6 -12 13 -16`).join(''), p.ink, 2.8)
    );
  },
};

const canyon: Scene = {
  alt: 'flat-topped rocks in layers',
  draw(pen) {
    const { p } = pen;
    const mesa = (x: number, w: number, top: number, foot: number) => {
      const flare = w * 0.22;
      const body: Point[] = [[x, top], [x + w, top], [x + w + flare * 0.3, top + (foot - top) * 0.5], [x + w + flare, foot], [x - flare, foot], [x - flare * 0.3, top + (foot - top) * 0.5]];
      const shade: Point[] = [[x + w * 0.62, top], [x + w, top], [x + w + flare * 0.3, top + (foot - top) * 0.5], [x + w + flare, foot], [x + w * 0.7, foot]];
      const band = (t: number, h: number) => box(x - flare * 0.2 - t * 6, top + (foot - top) * t, w + flare * 0.4 + t * 12, h);
      return (
        inked(poly(body), p.roof, p.ink, 4.2) + flat(band(0.16, 9) + band(0.4, 12), p.sand) + dots(poly(shade), 'l') +
        line(`M${x + w * 0.22} ${top + 8}v${(foot - top) * 0.42}M${x + w * 0.46} ${top + 20}v${(foot - top) * 0.36}`, p.ink, 2.6) + line(poly(body), p.ink, 4.2)
      );
    };
    return (
      sky(pen, 138, 134) +
      sun(pen, 138, 134, 38) +
      cloud(pen, 344, 142, 0.56) +
      inked('M-20 252L60 252L72 224L150 224L160 252L320 252L332 232L420 232L430 252H500V500H-20Z', p.far, p.ink, 3.6) +
      mesa(196, 104, 132, 300) +
      mesa(356, 62, 184, 296) +
      mesa(76, 52, 208, 296) +
      inked('M-20 292C80 280 180 296 260 290S420 282 500 294V500H-20Z', p.sandDark, p.ink, 4.2) +
      line('M60 316q12 -16 24 0M190 322q12 -16 24 0M330 314q12 -16 24 0M430 322q10 -14 20 0', p.leafDark, 6)
    );
  },
};

const lighthouse: Scene = {
  alt: 'a lighthouse on a rocky coast',
  draw(pen) {
    const { p } = pen;
    return (
      sky(pen, 262, 116) +
      flat('M262 116L-20 60V150ZM262 116L500 60V150Z', p.sun, ' fill-opacity=".8"') +
      birds(pen, [[130, 186, 1], [168, 170, 0.7], [378, 184, 0.8]]) +
      sea(pen, 256) +
      dots('M-20 258H500V276H-20Z', 'l') +
      boat(pen, 104, 286, 0.6) +
      inked('M150 330C166 292 196 270 224 272L320 262C372 264 420 286 500 276V500H130Z', p.near, p.ink, 4.4) +
      dots('M320 262C372 264 420 286 500 276V400H330C350 330 330 300 320 262Z', 'l') +
      inked(poly([[234, 274], [242, 138], [282, 138], [294, 272]]), p.foam, p.ink, 4) +
      flat(poly([[240.5, 164], [283.5, 164], [286, 192], [238.8, 192]]) + poly([[237, 222], [288.5, 222], [291, 250], [235.5, 250]]), p.roof) +
      dots(poly([[268, 138], [282, 138], [294, 272], [274, 273]]), 'm') +
      line(poly([[234, 274], [242, 138], [282, 138], [294, 272]]), p.ink, 4) +
      inked(box(234, 130, 56, 10), p.ribbonDark, p.ink, 3) +
      inked(box(246, 104, 32, 26), p.sun, p.ink, 3.4) +
      inked('M240 104Q262 74 284 104Z', p.roof, p.ink, 3.4) +
      line('M262 82V70M262 104V130', p.ink, 3) +
      inked(box(300, 238, 50, 32), p.wall, p.ink, 3.2) +
      inked(poly([[293, 240], [308, 218], [342, 218], [357, 240]]), p.roof, p.ink, 3.2) +
      flat(box(318, 248, 12, 14), p.ink) +
      inked('M120 334a16 16 0 0 1 28-10a18 18 0 0 1 32 2a14 14 0 0 1 22 10Z', p.foam, p.ink, 3.2)
    );
  },
};

export const SCENES = {
  mountain,
  volcano,
  harbour,
  desert,
  forest,
  jungle,
  island,
  city,
  village,
  river,
  waterfall,
  reef,
  ocean,
  ice,
  savanna,
  canyon,
  lighthouse,
} satisfies Record<string, Scene>;

export type SceneName = keyof typeof SCENES;

/** What an article has to say before a picture may be used. The number is how much one mention counts for. */
const SIGNS: [SceneName, RegExp, number][] = [
  ['volcano', /\bvolcan(?:o|oes|ic)\b/g, 4],
  ['waterfall', /\bwaterfalls?\b|\bfalls\b/g, 3],
  ['lighthouse', /\blighthouse\b/g, 4],
  ['canyon', /\bcanyons?\b|\bgorges?\b|\bmesas?\b/g, 3],
  ['savanna', /\bsavannah?s?\b|\bserengeti\b/g, 4],
  ['reef', /\bcoral\b|\breefs?\b|\batolls?\b/g, 3],
  ['desert', /\bdeserts?\b|\bdunes?\b|\boas[ie]s\b|\bsahara\b/g, 3],
  ['mountain', /\bmountain(?:s|ous)?\b|\balp(?:s|ine)\b|\bandes\b|\bhimalayas?\b|\bpeaks?\b|\bhighlands?\b/g, 2],
  ['harbour', /\bharbou?rs?\b|\bports?\b|\bseaports?\b|\bfishing (?:town|village)\b|\bcoast(?:al)?\b/g, 2],
  ['island', /\bislands?\b|\barchipelago\b|\bislets?\b/g, 2],
  ['forest', /\bforests?\b|\btaiga\b|\bwoodlands?\b/g, 2],
  ['river', /\brivers?\b|\bestuary\b|\bdelta\b/g, 2],
  ['city', /\bcapital\b|\blargest city\b|\bmetropoli(?:s|tan)\b|\bmost populous\b/g, 2],
];

/**
 * Chooses the picture for a place from what its article says, so that a
 * sticker never shows a volcano where there is none. An article that mentions
 * nothing drawable gets the small town.
 */
export function sceneFor(place: { isOcean: boolean; lat: number; text: string }, random: Random): SceneName {
  const polar = Math.abs(place.lat) > 64;
  if (place.isOcean) return polar ? 'ice' : Math.abs(place.lat) < 25 && random() < 0.5 ? 'reef' : 'ocean';

  const text = place.text.toLowerCase();
  const tropical = Math.abs(place.lat) < 20;
  const scores = SIGNS.map(([scene, sign, weight]) => ({ scene, score: (text.match(sign)?.length ?? 0) * weight })).filter(({ score }) => score > 0);
  if (Math.abs(place.lat) > 70) scores.push({ scene: 'ice', score: 6 });
  if (scores.length === 0) return 'village';

  const most = Math.max(...scores.map(({ score }) => score));
  const best = scores.filter(({ score }) => score === most);
  const { scene } = best[Math.floor(random() * best.length)];
  if (scene === 'forest' && tropical) return 'jungle';
  // The drawn island has palms on it.
  if (scene === 'island' && Math.abs(place.lat) > 30) return 'harbour';
  return scene;
}
