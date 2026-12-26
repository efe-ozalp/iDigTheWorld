import { outputCeiling, type CompletionRequest, type TokenUsage } from './provider.js';

/**
 * What the models cost, in US dollars per million tokens.
 *
 * From https://platform.claude.com/docs/en/about-claude/pricing, read on
 * 2026-12-24. This is the only place prices are written down: when a model is
 * added to the environment or a price changes, change it here.
 */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
  /** Five-minute cache. */
  cacheWrite: number;
  /** Prompts longer than this many tokens, cached ones included, are billed at `long`. */
  longFrom?: number;
  long?: Omit<Price, 'longFrom' | 'long'>;
}

export const PRICES: Record<string, Price> = {
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    longFrom: 100_000,
    long: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
  },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};

/** A model that is not in the table is billed as if it cost this much, so the cap can be met early but never overrun. */
const UNKNOWN: Price = { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 };

/** Dollars per million tokens and millionths of a dollar per token are the same number. */
export function costMicrousd(model: string, usage: TokenUsage): number {
  const price = PRICES[model] ?? UNKNOWN;
  const prompt = usage.input + usage.cacheRead + usage.cacheWrite;
  const rate = price.long && prompt > price.longFrom! ? price.long : price;
  return Math.ceil(
    usage.input * rate.input +
      usage.output * rate.output +
      usage.cacheRead * rate.cacheRead +
      usage.cacheWrite * rate.cacheWrite,
  );
}

/** Tokens the API adds around a prompt: the message frame and the instructions for a JSON schema. */
const FRAME_TOKENS = 1000;

/**
 * The most a request can cost. A token is never shorter than one byte, so the
 * prompt's length in bytes is a limit it cannot pass. That is several times the
 * usual cost, but it is only held while the call is being made.
 */
export function worstCaseMicrousd(model: string, request: CompletionRequest): number {
  const text = (request.system ?? '') + request.user + (request.schema ? JSON.stringify(request.schema) : '');
  const input = new TextEncoder().encode(text).length + FRAME_TOKENS;
  return costMicrousd(model, { input, output: outputCeiling(request), cacheRead: 0, cacheWrite: 0 });
}
