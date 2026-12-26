import Anthropic from '@anthropic-ai/sdk';
import { log } from '../server/log.js';

/**
 * The one door to the model. Everything that is written by AI goes through an
 * AiProvider, so another service could be added here without touching the rest.
 * Anthropic is the only one today.
 *
 * Server-side only. Nothing here may be imported from src/.
 */

export type ProviderName = 'anthropic';

/** What the model is asked for. Each job has its own model setting. */
export type AiJob = 'card' | 'check' | 'hint';

export type AiErrorKind =
  | 'config' // a setting is missing or wrong
  | 'auth' // the credentials were rejected, or lack permission
  | 'not_found' // no such model
  | 'rate_limit'
  | 'timeout'
  | 'network' // the connection could not be made, or was lost
  | 'refusal' // the model declined to answer
  | 'unusable' // it answered, but was cut off or never matched the schema
  | 'upstream'; // any other failure on the provider's side

/** Tokens as they are billed. Cached input is priced differently, so it is counted apart. */
export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** Every failure leaves this module as an AiError, so callers can branch on `kind`. */
export class AiError extends Error {
  readonly kind: AiErrorKind;
  /** Set when the model did answer, so the call was billed even though it is no use. */
  readonly usage?: TokenUsage;
  /** Whether it is certain that nothing was billed: the API answered with an error status, or was never asked. */
  readonly free: boolean;

  constructor(kind: AiErrorKind, message: string, { usage, free = false }: { usage?: TokenUsage; free?: boolean } = {}) {
    super(message);
    this.name = 'AiError';
    this.kind = kind;
    this.usage = usage;
    this.free = free || kind === 'config';
  }
}

export interface CompletionRequest {
  system?: string;
  user: string;
  /** Upper bound on the length of the answer, in tokens. Room to think is added on top. */
  maxTokens: number;
  /** Give up after this many milliseconds. */
  timeoutMs: number;
  /** The JSON Schema the answer must match. The text returned is then that JSON. */
  schema?: Record<string, unknown>;
  /** How hard to think. Current Claude models take this in place of a temperature. */
  effort?: 'low' | 'medium' | 'high';
}

export interface Completion {
  text: string;
  usage: TokenUsage;
}

export interface AiProvider {
  readonly name: ProviderName;
  readonly model: string;
  /** How requests are authenticated. Never the secret itself. */
  readonly auth: string;
  /** Sends one prompt and returns the answer with what it used. Rejects with an AiError. */
  ask(request: CompletionRequest): Promise<Completion>;
  /** The same, for callers that only want the text. */
  complete(request: CompletionRequest): Promise<string>;
}

/** The settings this module reads. Both the Worker's env and process.env fit. */
export interface AiSettings {
  AI_PROVIDER?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  ANTHROPIC_CHECK_MODEL?: string;
  ANTHROPIC_HINT_MODEL?: string;
  /** Another address for the API. Only obeyed in development. */
  ANTHROPIC_BASE_URL?: string;
  ENVIRONMENT?: string;
}

export function getProvider(env: AiSettings = process.env, job: AiJob = 'card'): AiProvider {
  const name = (env.AI_PROVIDER?.trim() || 'anthropic').toLowerCase();
  if (name === 'anthropic') return anthropicProvider(env, job);
  throw new AiError('config', `AI_PROVIDER must be "anthropic", not "${name}".`);
}

/** Whether a model can be asked at all, so that nothing is set in motion when it cannot. */
export function aiReady(env: AiSettings, job: AiJob = 'card'): boolean {
  try {
    getProvider(env, job);
    return true;
  } catch {
    return false;
  }
}

/**
 * Claude thinks before it answers, and that thinking counts against max_tokens.
 * This is added to every limit, so a short answer is never cut off.
 */
const THINKING_HEADROOM_TOKENS = 4096;

/** The most output one request can be billed for. Spending is reserved against this. */
export const outputCeiling = (request: CompletionRequest): number => request.maxTokens + THINKING_HEADROOM_TOKENS;

function modelFor(env: AiSettings, job: AiJob): string {
  // Models are read only from the environment; there is deliberately no default here.
  const own = { card: env.ANTHROPIC_MODEL, check: env.ANTHROPIC_CHECK_MODEL, hint: env.ANTHROPIC_HINT_MODEL }[job]?.trim();
  const model = own || env.ANTHROPIC_MODEL?.trim();
  if (!model) throw new AiError('config', 'ANTHROPIC_MODEL is not set.');
  return model;
}

const usageOf = (usage: Anthropic.Usage): TokenUsage => ({
  input: usage.input_tokens,
  output: usage.output_tokens,
  cacheRead: usage.cache_read_input_tokens ?? 0,
  cacheWrite: usage.cache_creation_input_tokens ?? 0,
});

/** Only an answer with an error status is certain not to be billed. After a lost connection the model may still have done the work. */
function anthropicFailure(err: unknown): AiError {
  if (err instanceof AiError) return err;
  const status = err instanceof Anthropic.APIError ? (err.status as number | undefined) : undefined;
  if (status !== undefined && status >= 400) {
    if (status === 401 || status === 403) return new AiError('auth', 'The Anthropic API rejected the key in ANTHROPIC_API_KEY.', { free: true });
    if (status === 404) return new AiError('not_found', 'The Anthropic API does not know the configured model.', { free: true });
    if (status === 429) return new AiError('rate_limit', 'Anthropic API rate limit reached.', { free: true });
    // It gave up on work it had begun, which is not a refusal.
    if (status === 504) return new AiError('timeout', 'The Anthropic API took too long to answer.');
    // Only the status: the API's own message can quote the prompt, which may be about the daily sticker.
    return new AiError('upstream', `The Anthropic API answered HTTP ${status}.`, { free: true });
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError || err instanceof Anthropic.APIUserAbortError) return tooLate();
  if (err instanceof Anthropic.APIConnectionError) return new AiError('network', 'The connection to the Anthropic API failed.');
  return new AiError('upstream', 'Unexpected failure while calling the Anthropic API.');
}

const tooLate = () => new AiError('timeout', 'The Anthropic API took too long to answer.');

/** Settles with the work, or fails when time is up, whatever the work is still waiting for. */
async function within<T>(timeoutMs: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(tooLate());
      stop.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([work(stop.signal), late]);
  } finally {
    clearTimeout(timer);
  }
}

const API_ADDRESS = 'https://api.anthropic.com';

/**
 * Where requests go, and the key with them. A stand-in for the API can be used
 * in development. Anywhere else the setting is ignored, so that a mistake or a
 * bad change to the settings can never send the key to somebody else.
 */
function addressOf(env: AiSettings): string {
  const other = env.ANTHROPIC_BASE_URL?.trim();
  if (env.ENVIRONMENT === 'development') return other || API_ADDRESS;
  // Cloudflare copies settings into process.env, where the SDK would find this one by itself.
  if (other || process.env.ANTHROPIC_BASE_URL?.trim()) log.error('config.ignored', { setting: 'ANTHROPIC_BASE_URL' });
  return API_ADDRESS;
}

function anthropicProvider(env: AiSettings, job: AiJob): AiProvider {
  const model = modelFor(env, job);
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new AiError('config', 'ANTHROPIC_API_KEY is not set.');

  const ask = async (request: CompletionRequest): Promise<Completion> => {
    // Everything the SDK would otherwise look up in process.env is given here. Retries are off
    // because each call is paid for from a reservation made for one attempt.
    const client = new Anthropic({ apiKey, authToken: null, baseURL: addressOf(env), maxRetries: 0 });
    const { system, user, timeoutMs, schema, effort = 'low' } = request;
    try {
      // The SDK's own timeout ends when the headers arrive. This one also covers an answer that stalls halfway.
      const response = await within(timeoutMs, (signal) =>
        client.messages.create(
          {
            model,
            max_tokens: outputCeiling(request),
            output_config: { effort, ...(schema ? { format: { type: 'json_schema' as const, schema } } : {}) },
            ...(system ? { system } : {}),
            messages: [{ role: 'user', content: user }],
          },
          { timeout: timeoutMs, signal },
        ),
      );
      const usage = usageOf(response.usage);
      if (response.stop_reason === 'refusal') throw new AiError('refusal', 'The model declined to answer.', { usage });
      // Anything but a normal finish may be cut short, or not match the schema.
      if (response.stop_reason !== 'end_turn') {
        throw new AiError('unusable', `The model stopped early (${response.stop_reason}).`, { usage });
      }
      const blocks = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : []));
      // With a schema, the JSON is the last text block.
      const text = schema ? (blocks.at(-1) ?? '') : blocks.join('');
      if (!text.trim()) throw new AiError('unusable', 'The model returned no text.', { usage });
      return { text, usage };
    } catch (err) {
      throw anthropicFailure(err);
    }
  };

  return { name: 'anthropic', model, auth: 'API key', ask, complete: async (request) => (await ask(request)).text };
}
