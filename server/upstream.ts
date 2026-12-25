import type { UpstreamModule } from './modules.js';

/**
 * The only way the server calls Wikimedia.
 *
 * FOUNDATION VERSION: identified and timed out, but not paced. The platform
 * agent owns this file and adds the shared queue before this meets real traffic.
 */
export const upstream: UpstreamModule = {
  async fetchJson(url, timeoutMs, ctx) {
    const contact = ctx.env.CONTACT?.trim();
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': `iDigTheWorld/1.0${contact ? ` (${contact})` : ''}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  },
};
