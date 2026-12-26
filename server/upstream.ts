import type { Outcome } from './governor.js';
import { log } from './log.js';
import type { Ctx, UpstreamModule } from './modules.js';

/**
 * The only way the server calls Wikimedia. Every call waits for its turn in the
 * Governor, says who we are, and ends within the time its caller allowed. No
 * answer, for whatever reason, is null: the page then shows less, or the
 * browser asks Wikipedia itself.
 */

const HOSTS = ['wikipedia.org', 'wikivoyage.org', 'wikidata.org', 'wikimedia.org'];
/** Not worth starting a call with less time than this left. */
const SHORTEST_CALL_MS = 100;
/** The first call, plus a retry or a few redirects. */
const MAX_CALLS = 4;
/** Far above any article or photo we ask for, and well inside a Worker's memory. */
const MAX_JSON_BYTES = 8 * 1024 * 1024;

/** The address if it is one of Wikimedia's own, over https; otherwise null. */
function wikimediaAddress(address: string, base?: URL): URL | null {
  const url = URL.canParse(address, base) ? new URL(address, base) : null;
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  return HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)) ? url : null;
}

/** Retry-After as milliseconds. It is either a number of seconds or a date. */
function retryAfterMs(response: Response): number | undefined {
  const value = response.headers.get('Retry-After')?.trim();
  if (!value) return undefined;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

/** The whole body, or null once it turns out larger than allowed. */
async function readUpTo(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  if (Number(response.headers.get('Content-Length') ?? 0) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.byteLength;
  }
  return whole;
}

const userAgent = (ctx: Ctx): string => {
  const contact = ctx.env.CONTACT?.trim();
  return `iDigTheWorld/1.0${contact ? ` (${contact})` : ''}`;
};

type Step = { done: { type: string; bytes: Uint8Array } | null } | { goTo: URL };

/** One call, made while holding a turn. */
async function callOnce(url: URL, accept: string, maxBytes: number, ms: number, ctx: Ctx): Promise<[Step, Outcome]> {
  const response = await fetch(url, {
    headers: { Accept: accept, 'User-Agent': userAgent(ctx) },
    // Followed by hand, so that every stop on the way is checked.
    redirect: 'manual',
    signal: AbortSignal.timeout(ms),
  });
  const { status } = response;
  if (status === 429 || status === 503) {
    await response.body?.cancel();
    log.warn('upstream.refused', { host: url.hostname, status });
    return [{ goTo: url }, { kind: 'refused', pauseMs: retryAfterMs(response) }];
  }
  if (status >= 300 && status < 400) {
    await response.body?.cancel();
    const location = response.headers.get('Location');
    const next = location ? wikimediaAddress(location, url) : null;
    return [next ? { goTo: next } : { done: null }, { kind: 'answered' }];
  }
  if (!response.ok) {
    await response.body?.cancel();
    // "No such article" is an answer. A server error is not.
    return [{ done: null }, { kind: status >= 500 ? 'failed' : 'answered' }];
  }
  const bytes = await readUpTo(response, maxBytes);
  return [{ done: bytes && { type: response.headers.get('Content-Type') ?? '', bytes } }, { kind: 'answered' }];
}

async function request(address: string, accept: string, maxBytes: number, timeoutMs: number, ctx: Ctx) {
  let url = wikimediaAddress(address);
  if (!url) {
    log.error('upstream.not_wikimedia');
    return null;
  }
  const deadline = Date.now() + timeoutMs;
  const governor = ctx.env.GOVERNOR.getByName('wikimedia');
  let refused = false;

  for (let call = 0; call < MAX_CALLS; call++) {
    const patience = deadline - Date.now() - SHORTEST_CALL_MS;
    if (patience <= 0) return null;
    let turn: number | null;
    try {
      turn = await governor.acquire(patience);
    } catch (error) {
      // Without the queue we don't call at all: better a thin page than being shut out by Wikimedia.
      log.error('upstream.no_governor', { error });
      return null;
    }
    if (turn === null) return null;

    let step: Step = { done: null };
    let outcome: Outcome = { kind: 'failed' };
    try {
      [step, outcome] = await callOnce(url, accept, maxBytes, Math.max(1, deadline - Date.now()), ctx);
    } catch (error) {
      log.warn('upstream.failed', { host: url.hostname, error });
    }
    const released = governor.release(turn, outcome).catch(() => {});
    if ('done' in step) {
      ctx.waitUntil(released);
      return step.done;
    }
    // The pause has to be in place before asking for the next turn.
    await released;
    if (outcome.kind === 'refused' && refused) return null;
    refused = outcome.kind === 'refused';
    url = step.goTo;
  }
  return null;
}

export const upstream: UpstreamModule = {
  async fetchJson(url, timeoutMs, ctx) {
    const found = await request(url, 'application/json', MAX_JSON_BYTES, timeoutMs, ctx);
    if (!found) return null;
    try {
      return JSON.parse(new TextDecoder().decode(found.bytes));
    } catch {
      // Commons answers some refusals in plain text, with status 200.
      return null;
    }
  },
};

/** A picture from Commons, for keeping our own copy. Null when it is too big, not a picture, or failed. */
export async function fetchPicture(
  url: string,
  maxBytes: number,
  timeoutMs: number,
  ctx: Ctx,
): Promise<{ type: string; bytes: Uint8Array } | null> {
  const found = await request(url, 'image/*', maxBytes, timeoutMs, ctx);
  return found?.type.startsWith('image/') ? found : null;
}
