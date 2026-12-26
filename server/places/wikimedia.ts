import type { Get } from '../../shared/wikipedia.js';
import type { Ctx } from '../modules.js';
import { upstream } from '../upstream.js';

/** Generous, because the player is never kept waiting this long: see details.ts and sources.ts. */
const TIMEOUT_MS = 9000;

/** The server's way to ask Wikimedia something: paced and identified by server/upstream.ts. */
export const wikimediaFor =
  (ctx: Ctx): Get =>
  (url) =>
    upstream.fetchJson(url, TIMEOUT_MS, ctx);
