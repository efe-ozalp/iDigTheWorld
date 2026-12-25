/**
 * The headers every answer carries. The Worker adds API_HEADERS to what the
 * routes return; the build writes the page's own into the "_headers" file that
 * Cloudflare reads for static files (see vite.config.ts).
 */

/** What the app may load, and from where. Everything not listed is refused by the browser. */
const PAGE_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  // The globe library adds its own <style> element, and React writes style attributes.
  "style-src 'self' 'unsafe-inline'",
  // Photographs come straight from Commons. data: is the paper grain in app.css.
  "img-src 'self' data: https://*.wikimedia.org",
  // Our own API, and Wikimedia for places the server could not look up in time.
  "connect-src 'self' https://*.wikipedia.org https://*.wikivoyage.org https://*.wikimedia.org https://www.wikidata.org",
  "font-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const COMMON = {
  'X-Content-Type-Options': 'nosniff',
  // Wikimedia sees which site asked for a picture, never which page or place.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

const PAGE_HEADERS = {
  ...COMMON,
  'Content-Security-Policy': PAGE_POLICY,
  'Permissions-Policy':
    'accelerometer=(), browsing-topics=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(), serial=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  // For browsers too old to know frame-ancestors.
  'X-Frame-Options': 'DENY',
};

/** Browsers then use https for a year without being asked. Never sent from a developer's machine. */
const HTTPS_ONLY = { 'Strict-Transport-Security': 'max-age=31536000' };

export function apiHeaders(environment: string): Record<string, string> {
  return {
    ...COMMON,
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Cross-Origin-Resource-Policy': 'same-origin',
    // An address under /api is never a page for a search result.
    'X-Robots-Tag': 'noindex',
    ...(environment === 'development' ? {} : HTTPS_ONLY),
  };
}

export interface SiteSettings {
  environment: string;
  /** Asks search engines to leave the whole site out. */
  noindex: boolean;
}

/**
 * Pictures that keep their file names. The first group is only ever asked for
 * with a fingerprint on the end (?v=...), which changes when any picture does;
 * a test checks that. The second also turns up in stored data without one.
 */
export const FINGERPRINTED_FOLDERS = ['objects', 'particles', 'textures'];
const PLAIN_FOLDERS = ['photos', 'stickers'];

/** The "_headers" file, in the format Cloudflare's static files use. */
export function headersFile({ environment, noindex }: SiteSettings): string {
  const rule = (path: string, headers: Record<string, string>) =>
    [path, ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`)].join('\n');
  return [
    // The page itself keeps Cloudflare's default, "max-age=0, must-revalidate": always checked, rarely sent again.
    rule('/*', {
      ...PAGE_HEADERS,
      ...(environment === 'development' ? {} : HTTPS_ONLY),
      ...(noindex ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}),
    }),
    // A different file has a different name, so a saved copy can never be out of date.
    rule('/assets/*', { 'Cache-Control': 'public, max-age=31536000, immutable' }),
    ...FINGERPRINTED_FOLDERS.map((folder) => rule(`/${folder}/*`, { 'Cache-Control': 'public, max-age=2592000' })),
    // A replaced picture is seen by everyone within the hour. Checking costs one tiny answer.
    ...PLAIN_FOLDERS.map((folder) => rule(`/${folder}/*`, { 'Cache-Control': 'public, max-age=3600, must-revalidate' })),
    '',
  ].join('\n\n');
}

/** While noindex is on, crawlers are let in, because one that is kept out never sees the header that says so. */
export const robotsFile = ({ noindex }: SiteSettings): string =>
  noindex ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /api/\n';
