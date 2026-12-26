/**
 * Splits a summary into sentences. Rough but good enough for display: a break
 * is a full stop, question mark or exclamation mark followed by a space and a
 * capital letter, and very short pieces (abbreviations) are joined back on.
 * Pieces that do not suit are dropped before that, so that none takes its neighbour along.
 */
export function sentences(text: string, suits: (sentence: string) => boolean = () => true): string[] {
  const parts = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z"“])/).filter(suits);
  const out: string[] = [];
  for (const part of parts) {
    if (out.length > 0 && out[out.length - 1].length < 30) out[out.length - 1] += ` ${part}`;
    else out.push(part);
  }
  return out;
}

/**
 * The opening of an article is the summary, and the sentences after it are the
 * facts. A short article gives up only its first sentence as the summary.
 * A sentence that does not suit is left out, and the next one takes its place.
 */
export function openingOf(extract: string, suits: (sentence: string) => boolean = () => true, maxFacts = 4): { summary: string; facts: string[] } {
  const lines = sentences(extract.replace(/\s*\((?:[^()]|\([^()]*\))*(?:listen|pronounced|\[)(?:[^()]|\([^()]*\))*\)/gi, ''), suits);
  const lead = lines.length >= 4 ? 2 : 1;
  return { summary: lines.slice(0, lead).join(' '), facts: lines.slice(lead, lead + maxFacts).filter((line) => line.length <= 320) };
}
