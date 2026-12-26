/**
 * Fitting words on a sticker. The drawing is made without a browser, so
 * nothing can be measured: widths are estimated from the kind of letter, and
 * every line also carries a fixed length, so that a wider font on somebody's
 * machine is squeezed rather than spilling over the edge.
 */

/** Makes text safe to put in SVG, as content or inside a quoted attribute. */
export function escapeXml(text: string): string {
  return (
    text
      // Characters XML does not allow at all, even escaped, and invisible ones that reorder text.
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069\uFFFE\uFFFF]/g, '')
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  );
}

/** Tidies a name from the gazetteer: single spaces, composed letters, nothing invisible. */
export const tidy = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}]/gu, (c) => (c === '\u200c' || c === '\u200d' ? c : ''))
    .replace(/\s+/g, ' ')
    .trim();

/** The width of one letter in a bold serif, as a share of the font size. */
function letterWidth(letter: string): number {
  if (/^\p{M}|^[\u200c\u200d]/u.test(letter)) return 0;
  if (/^\s/.test(letter)) return 0.28;
  // Scripts whose letters fill a square.
  if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uff60]/u.test(letter)) return 1.02;
  if (/^[iljI|!.,:;'’ıí]/.test(letter)) return 0.36;
  if (/^[ftr()\-‐]/.test(letter)) return 0.45;
  if (/^[mMwWÆŒ@—]/.test(letter)) return 0.98;
  if (/^[\p{Script=Latin}\p{Script=Greek}]/u.test(letter)) return /^\p{Lu}/u.test(letter) ? 0.76 : 0.57;
  if (/^\p{Script=Cyrillic}/u.test(letter)) return /^\p{Lu}/u.test(letter) ? 0.82 : 0.66;
  if (/^[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(letter)) return 0.58;
  if (/^\d/.test(letter)) return 0.58;
  return 0.74;
}

/** Whole characters as a reader sees them, so an accent or a vowel sign is never split from its letter. */
const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
export const lettersOf = (text: string): string[] => Array.from(segmenter.segment(text), ({ segment }) => segment);

export const widthOf = (text: string): number => lettersOf(text).reduce((sum, letter) => sum + letterWidth(letter), 0);

const isSquare = (letter: string) => /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(letter);

/** The pieces a name may be broken between. A very long word is cut, with hyphens. */
function pieces(text: string, longest: number): { text: string; gap: string }[] {
  const parts: { text: string; gap: string }[] = [];
  for (const word of text.split(' ')) {
    const letters = lettersOf(word);
    // Chinese and Japanese may break anywhere, and take no hyphen.
    if (letters.length > 4 && letters.every(isSquare)) {
      letters.forEach((letter, i) => parts.push({ text: letter, gap: i === 0 ? ' ' : '' }));
      continue;
    }
    // A hyphenated name breaks after its hyphens.
    const joints = word.split(/(?<=[-‐–/])/);
    joints.forEach((joint, i) => {
      const inJoint = lettersOf(joint);
      const cuts = Math.max(1, Math.ceil(inJoint.length / longest));
      const size = Math.ceil(inJoint.length / cuts);
      for (let c = 0; c < cuts; c++) {
        const cut = inJoint.slice(c * size, (c + 1) * size).join('');
        parts.push({ text: c < cuts - 1 ? `${cut}-` : cut, gap: i === 0 && c === 0 ? ' ' : '' });
      }
    });
  }
  return parts;
}

/** Breaks a name into at most `count` lines, as even as possible. */
function breakInto(text: string, count: number): string[] {
  const parts = pieces(text, count === 1 ? Infinity : 22);
  const join = (from: number, to: number) =>
    parts.slice(from, to).reduce((line, part, i) => line + (i === 0 ? '' : part.gap) + part.text, '');
  if (count === 1 || parts.length === 1) return [join(0, parts.length)];

  // The best way to finish from each piece onward, tried for every number of lines left.
  const best = (from: number, lines: number): { widest: number; lines: string[] } => {
    const rest = join(from, parts.length);
    if (lines === 1 || from === parts.length - 1) return { widest: widthOf(rest), lines: [rest] };
    let winner = { widest: widthOf(rest), lines: [rest] };
    for (let cut = from + 1; cut < parts.length; cut++) {
      const line = join(from, cut);
      const width = widthOf(line);
      if (width >= winner.widest) break;
      const after = best(cut, lines - 1);
      const widest = Math.max(width, after.widest);
      if (widest < winner.widest) winner = { widest, lines: [line, ...after.lines] };
    }
    return winner;
  };
  return best(0, count).lines;
}

export interface Fitted {
  lines: { text: string; width: number }[];
  size: number;
}

/** The largest setting of a name that fits the space, on one to `maxLines` lines. */
export function fit(text: string, box: { width: number; height: number; maxLines: number; maxSize: number }): Fitted {
  let best: Fitted | null = null;
  for (let count = 1; count <= box.maxLines; count++) {
    // A name of hundreds of letters cannot be read at sticker size: it ends in an ellipsis.
    const lines = breakInto(text, count).map((line) => {
      const letters = lettersOf(line);
      return letters.length > 60 ? `${letters.slice(0, 59).join('')}…` : line;
    });
    const widest = Math.max(...lines.map(widthOf), 0.5);
    const size = Math.min(box.maxSize, box.width / widest, box.height / (lines.length * 1.04));
    // More lines only if they buy a clearly bigger letter.
    if (!best || size > best.size * 1.18) {
      best = { size, lines: lines.map((line) => ({ text: line, width: widthOf(line) * size })) };
    }
  }
  return best!;
}
