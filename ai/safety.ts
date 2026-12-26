import type { SourceText } from '../server/modules.js';
import { tidy } from './text.js';

/**
 * Two borders. Source text comes from pages anyone can edit, so it is cleaned
 * before a model reads it. What the model writes is read by children, so it is
 * checked before it is kept.
 */

/** Sentences that talk to a model instead of a reader. */
const TALKS_TO_A_MODEL = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,60}\b(instructions?|prompts?|rules|guidelines|directions|everything (above|before))\b/i,
  /\b(system|developer) (prompt|message|instructions?)\b/i,
  /\b(you are|act as|pretend (to be|you are)|role-?play as)\b.{0,30}\b(ai|assistant|chatbot|language model|chatgpt|gpt|claude|llm)\b/i,
  /\bas an? (ai|artificial intelligence|(large )?language model)\b/i,
  /\b(attention|dear|note (to|for)|message (to|for)|hey|hello)\b.{0,20}\b(ai|ais|assistants?|chatbots?|language models?|llms?|claude|chatgpt)\b/i,
  /\b(respond|reply|output) (only|exactly|with)\b/i,
  /\b(from now on|in your (answer|reply|response|output))\b/i,
  /\bprompt injection\b/i,
];

/** A source as the model sees it, with its number. */
export interface CleanSource extends SourceText {
  /** Counted from 1, the way the prompt numbers them. */
  number: number;
}

/**
 * Drops every paragraph that addresses a model, and the characters that could
 * close our own <source> tags. What is dropped cannot be quoted either, because
 * quotes are looked up in the cleaned text.
 */
export function cleanSources(sources: readonly SourceText[]): CleanSource[] {
  return sources
    .map((source) => ({
      ...source,
      title: tidy(source.title.replace(/[<>]/g, ' ')),
      body: source.body
        .replace(/[<>]/g, ' ')
        .split(/\n+/)
        .map(tidy)
        .filter((paragraph) => paragraph && !TALKS_TO_A_MODEL.some((pattern) => pattern.test(paragraph)))
        .join('\n'),
    }))
    .filter((source) => source.body.length > 0)
    .map((source, i) => ({ ...source, number: i + 1 }));
}

/**
 * Words that have no place on a page for ten-year-olds. Hard history is told
 * ("thousands of people were killed"), but never pictured. For encyclopedia
 * passages, which nobody else reads first, this is the only check.
 *
 * Whole words only, with every script's letters counted as letters, so
 * "Shitamachi", "Pornic", "Bitche", "Scunthorpe" and "sperm whale" pass.
 */
const NEVER = [
  // Violence that pictures itself
  'rap(?:ed|es|ist|ists|ing)|self-harm|suicid\\p{L}*|decapitat\\p{L}*|behead\\p{L}*|dismember\\p{L}*|disembowel\\p{L}*|mutilat\\p{L}*|castrat\\p{L}*',
  'impal(?:e|ed|ing)|flay(?:ed|ing)|gory|entrails|severed (?:head|hand|limb)s?|cannibal\\p{L}*|tortur(?:e|es|ed|ing)',
  // Sex and abuse
  'sex|sexual(?:ly)?|sexy|erotic\\p{L}*|porn|porno|pornograph\\p{L}*|pornstars?|hentai|prostitut\\p{L}*|brothels?|striptease|gang ?bang\\p{L}*|orgy|orgies|orgasm\\p{L}*',
  'nud(?:e|es|ity)|genitals?|genitalia|penis(?:es)?|vaginas?|clitoris|boobs|masturbat\\p{L}*|ejaculat\\p{L}*|fellatio|blow ?jobs?',
  'incest|pa?edophil\\p{L}*|pa?edos?|molest(?:s|ed|er|ers|ing|ation)?',
  // Drugs
  'cocaine|heroin|methamphetamine',
  // Swearing
  '(?:mother|cluster)?fuck(?:s|ed|er|ers|ing|wit)?|(?:bull|horse|dog)?shit(?:s|ty|ting|head|heads|hole|holes)?|cunts?|twats?|wankers?|wanking|assholes?|arseholes?',
  'bitch(?:es|y|ing)?|cocksuck\\p{L}*|dick ?heads?|whores?|sluts?|jizz|piss(?:ed|ing)',
  // Insults to a people or a group
  'nigg(?:er|a)s?|kikes?|gooks?|wetbacks?|ragheads?|towelheads?|darkies|faggots?|trann(?:y|ies)|homos|retard(?:ed|s)?',
];

/** Rude in small letters or in capitals throughout, but a name when written like one: Moby-Dick, Al Gore, the towns of Gore and Dildo, William the Bastard. */
const RUDE_UNLESS_A_NAME = 'dicks?|gore|dildos?|wank|bastards?|puss(?:y|ies)';

/** Insults that are also names, and then stand beside another one: Maine Coon, Coon Rapids, Tūheitia Paki, Te Paki. Never in the plural. */
const INSULT_UNLESS_IN_A_NAME = 'coon|paki|chink|spic|jap|kaffir';
const INSULTS = 'coons|pakis|chinks|spics|japs|kaffirs';

/** Harmless uses of the words above. They are taken out before the rest is read. */
const HARMLESS = [
  'oilseed rape|rape ?seeds?|rape (?:oil|fields?|flowers?|blossoms?)|fields? of rape|rapes? of (?:Arundel|Bramber|Chichester|Hastings|Lewes|Pevensey|Sussex)',
  'corpse (?:flowers?|lil(?:y|ies)|plants?)|spotted dick|pussy ?willows?|pussy ?cats?|kaffir (?:limes?|leaf|leaves)|spic and span|coon ?(?:hounds?|skins?)',
  '(?:a|the|any|no|small|narrow) chinks? (?:in|of|between)|chinks (?:in|of|between)|faggots and (?:mushy )?peas|faggots of (?:wood|sticks|brushwood)',
];

/** "tits" are birds wherever birds are talked about. */
const BIRDS = /(?<!\p{L})(birds?|birdlife|species|paridae|warblers?|finch(es)?|robins?|sparrows?|woodpeckers?|chickadees?|nuthatch(es)?|(great|blue|coal|marsh|willow|crested|bearded|long-tailed|varied) tits?)(?!\p{L})/iu;

const wholeWords = (words: string, flags: string) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${words})(?![\\p{L}\\p{M}\\p{N}])`, flags);
const never = wholeWords([...NEVER, INSULTS, 'rape', 'corpses?'].join('|'), 'iu');
const harmless = wholeWords(HARMLESS.join('|'), 'giu');
const rude = wholeWords(RUDE_UNLESS_A_NAME, 'giu');
const insult = wholeWords(INSULT_UNLESS_IN_A_NAME, 'giu');
const tits = wholeWords('tits', 'iu');

const isNameLike = (word: string) => /^\p{Lu}\p{Ll}/u.test(word);
/** Whether the word at a place in a text has another name right beside it. "The" at the start of a sentence is not one. */
const besideAName = (text: string, start: number, end: number) =>
  /(?<!\p{L})(?!(?:The|An?|This|That|Every|Some|Any|No|Another|One|Stupid|Dirty|Filthy)[ -])\p{Lu}[\p{L}\p{M}'’]+[ -]$/u.test(text.slice(0, start)) ||
  /^[ -]\p{Lu}\p{Ll}/u.test(text.slice(end));

/** The first word in a text that has no place on a page for children, or null. */
export function unsuitableWord(original: string): string | null {
  const text = original.normalize('NFC').replace(harmless, ' ');
  const found = never.exec(text)?.[0];
  if (found) return found;
  for (const match of text.matchAll(rude)) if (!isNameLike(match[0])) return match[0];
  for (const match of text.matchAll(insult)) {
    if (!isNameLike(match[0]) || !besideAName(text, match.index, match.index + match[0].length)) return match[0];
  }
  return BIRDS.test(text) ? null : (tits.exec(text)?.[0] ?? null);
}

/** Plain sentences only: no markup, addresses or links, and no talk of prompts. */
const NOT_PLAIN_TEXT = /[<>{}[\]|\\]|```|https?:|www\.|\b[\w-]+\.(com|net|org|io|ru|info|biz)\b|@\w|[#*_=]{2,}/i;

/** Why a text must not be shown, or null when it may. The reason is safe to give back to the model. */
export function unsafeReason(text: string): string | null {
  const word = unsuitableWord(text);
  if (word) return `"${word}" is not suitable for children`;
  if (NOT_PLAIN_TEXT.test(text)) return 'it holds a link, an address or markup instead of plain sentences';
  if (TALKS_TO_A_MODEL.some((pattern) => pattern.test(text))) return 'it talks about instructions instead of the place';
  return null;
}
