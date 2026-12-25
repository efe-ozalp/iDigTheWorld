import type { Governor } from '../server/governor.js';

/**
 * Everything the Worker is given: databases, storage and settings. Bindings are
 * declared in wrangler.jsonc; every setting is described in .env.example.
 */
export interface Env {
  /** About the world: gazetteer, places, sources, cards. Can be rebuilt. */
  CONTENT: D1Database;
  /** About players: passports, digs, the daily sticker. Precious. */
  GAME: D1Database;
  /** Sticker artwork and photo copies for the daily places. */
  ART: R2Bucket;
  /** The built app. */
  ASSETS?: Fetcher;
  /** The one queue for calls to Wikimedia. Used only by server/upstream.ts. */
  GOVERNOR: DurableObjectNamespace<Governor>;
  /** Cloudflare's own counter, against floods. Used only by server/limits.ts. */
  FLOOD?: RateLimit;

  /** "development", "staging" or "production". */
  ENVIRONMENT: string;
  /** "true" asks search engines to leave the site out. Read when the site is built, not here. */
  NOINDEX?: string;

  AI_PROVIDER?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  ANTHROPIC_CHECK_MODEL?: string;
  ANTHROPIC_HINT_MODEL?: string;
  /** Only for tests: a stand-in for the Anthropic API. */
  ANTHROPIC_BASE_URL?: string;
  AI_DAILY_CAP_USD?: string;

  COOKIE_SECRET?: string;
  NETWORK_SALT?: string;
  ADMIN_TOKEN?: string;
  CONTACT?: string;
  /** The commit that was deployed. Set by the deploy workflow, shown by /api/health. */
  VERSION?: string;
}
