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
 * ("thousands of people were killed"), but never pictured. Whole words only,
 * so "rapeseed" and "Essex" pass.
 */
const NOT_FOR_CHILDREN =
  /\b(rap(e|ed|es|ist|ists|ing)|sex|sexual(ly)?|sexy|erotic\w*|porn\w*|prostitut\w*|brothels?|nud(e|es|ity)|genitals?|orgy|orgies|incest|p(a)?edophil\w*|suicid\w*|self-harm|decapitat\w*|behead\w*|dismember\w*|disembowel\w*|mutilat\w*|castrat\w*|impal(e|ed|ing)|flay(ed|ing)|gore|gory|entrails|severed (head|heads|hand|hands|limb|limbs)|corpses?|cannibal\w*|torture[ds]?|torturing|cocaine|heroin|methamphetamine|fuck\w*|shit\w*|bitch\w*|bastards?|whores?|sluts?|nigger\w*|faggots?|retard(ed|s)?)\b/i;

/** Plain sentences only: no markup, addresses or links, and no talk of prompts. */
const NOT_PLAIN_TEXT = /[<>{}[\]|\\]|```|https?:|www\.|\b[\w-]+\.(com|net|org|io|ru|info|biz)\b|@\w|[#*_=]{2,}/i;

/** Why a text must not be shown, or null when it may. The reason is safe to give back to the model. */
export function unsafeReason(text: string): string | null {
  const word = NOT_FOR_CHILDREN.exec(text)?.[0];
  if (word) return `"${word}" is not suitable for children`;
  if (NOT_PLAIN_TEXT.test(text)) return 'it holds a link, an address or markup instead of plain sentences';
  if (TALKS_TO_A_MODEL.some((pattern) => pattern.test(text))) return 'it talks about instructions instead of the place';
  return null;
}
