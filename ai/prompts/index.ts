import { ai } from '../../config/ai.js';
import { cardV1 } from './card-v1.js';
import { hintV1 } from './hint-v1.js';

/** Every released version. config/ai.ts says which one is in use, and only a number listed here type-checks. */
const CARDS = { 1: cardV1 };
const HINTS = { 1: hintV1 };

export const cardPrompt = CARDS[ai.cardPromptVersion];
export const hintPrompt = HINTS[ai.hintPromptVersion];
