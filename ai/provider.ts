import Anthropic from '@anthropic-ai/sdk';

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
  | 'network' // the provider could not be reached at all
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

  constructor(kind: AiErrorKind, message: string, usage?: TokenUsage) {
    super(message);
    this.name = 'AiError';
    this.kind = kind;
    this.usage = usage;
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
  ANTHROPIC_BASE_URL?: string;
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

function anthropicFailure(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new AiError('auth', 'The Anthropic API rejected the key in ANTHROPIC_API_KEY.');
  }
  if (err instanceof Anthropic.NotFoundError) {
    return new AiError('not_found', 'The Anthropic API does not know the configured model.');
  }
  if (err instanceof Anthropic.RateLimitError) return new AiError('rate_limit', 'Anthropic API rate limit reached.');
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new AiError('timeout', 'The Anthropic API took too long to answer.');
  }
  if (err instanceof Anthropic.APIConnectionError) return new AiError('network', 'Could not reach the Anthropic API.');
  // Only the status: the API's own message can quote the prompt, which may be about the daily sticker.
  if (err instanceof Anthropic.APIError) return new AiError('upstream', `The Anthropic API answered HTTP ${err.status}.`);
  return new AiError('upstream', 'Unexpected failure while calling the Anthropic API.');
}

function anthropicProvider(env: AiSettings, job: AiJob): AiProvider {
  const model = modelFor(env, job);
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new AiError('config', 'ANTHROPIC_API_KEY is not set.');

  // Retries are off because each call is paid for from a reservation made for one attempt.
  const client = new Anthropic({ apiKey, baseURL: env.ANTHROPIC_BASE_URL?.trim() || undefined, maxRetries: 0 });

  const ask = async (request: CompletionRequest): Promise<Completion> => {
    const { system, user, timeoutMs, schema, effort = 'low' } = request;
    try {
      const response = await client.messages.create(
        {
          model,
          max_tokens: outputCeiling(request),
          output_config: { effort, ...(schema ? { format: { type: 'json_schema' as const, schema } } : {}) },
          ...(system ? { system } : {}),
          messages: [{ role: 'user', content: user }],
        },
        { timeout: timeoutMs },
      );
      const usage = usageOf(response.usage);
      if (response.stop_reason === 'refusal') throw new AiError('refusal', 'The model declined to answer.', usage);
      // Anything but a normal finish may be cut short, or not match the schema.
      if (response.stop_reason !== 'end_turn') {
        throw new AiError('unusable', `The model stopped early (${response.stop_reason}).`, usage);
      }
      const blocks = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : []));
      // With a schema, the JSON is the last text block.
      const text = schema ? (blocks.at(-1) ?? '') : blocks.join('');
      if (!text.trim()) throw new AiError('unusable', 'The model returned no text.', usage);
      return { text, usage };
    } catch (err) {
      throw anthropicFailure(err);
    }
  };

  return { name: 'anthropic', model, auth: 'API key', ask, complete: async (request) => (await ask(request)).text };
}
