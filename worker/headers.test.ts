/// <reference types="vite/types/importMeta.d.ts" />
import { describe, expect, it } from 'vitest';
import { apiHeaders, FINGERPRINTED_FOLDERS, headersFile, robotsFile } from './headers.js';

const live = { environment: 'production', noindex: false };

/** The headers a path ends up with, the way Cloudflare applies the file: every matching rule adds its own. */
function headersFor(path: string, file: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const block of file.trim().split('\n\n')) {
    const [pattern, ...lines] = block.split('\n');
    if (!path.startsWith(pattern.replace('*', ''))) continue;
    for (const line of lines) {
      const [, name, value] = /^ {2}([^:]+): (.*)$/.exec(line)!;
      // Two rules setting one header would be joined with a comma, which breaks most headers.
      expect(found.has(name), `${name} is set twice for ${path}`).toBe(false);
      found.set(name, value);
    }
  }
  return found;
}

describe('the headers on static files', () => {
  it('keep hashed files for a year, pictures for less, and the page never', () => {
    const file = headersFile(live);
    expect(headersFor('/assets/index-abc123.js', file).get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(headersFor('/', file).has('Cache-Control')).toBe(false);
    expect(headersFor('/index.html', file).has('Cache-Control')).toBe(false);
    for (const folder of ['objects', 'particles', 'photos', 'stickers', 'textures']) {
      expect(headersFor(`/${folder}/a.png`, file).get('Cache-Control'), folder).not.toContain('immutable');
    }
  });

  it('protect every file, and stay within what Cloudflare reads', () => {
    const file = headersFile(live);
    for (const path of ['/', '/assets/a.js', '/objects/a.png']) {
      const headers = headersFor(path, file);
      expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
      const policy = headers.get('Content-Security-Policy')!;
      expect(policy).toContain("script-src 'self';");
      expect(policy).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/);
    }
    for (const line of file.split('\n')) expect(line.length).toBeLessThan(2000);
  });

  it('switch search engines and https-only on and off', () => {
    const hidden = headersFor('/', headersFile({ environment: 'staging', noindex: true }));
    expect(hidden.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(headersFor('/', headersFile(live)).has('X-Robots-Tag')).toBe(false);
    expect(headersFor('/', headersFile({ environment: 'development', noindex: true })).has('Strict-Transport-Security')).toBe(false);
    expect(apiHeaders('development')).not.toHaveProperty('Strict-Transport-Security');
    // A crawler that is kept out by robots.txt never sees the noindex header.
    expect(robotsFile({ environment: 'staging', noindex: true })).not.toContain('Disallow');
    expect(robotsFile(live)).toContain('Disallow: /api/');
  });
});

it('pictures that are kept for a month are always asked for with a fingerprint', () => {
  const sources = import.meta.glob<string>('../src/**/*.{ts,tsx,css}', { query: '?raw', import: 'default', eager: true });
  const address = new RegExp(`/(?:${FINGERPRINTED_FOLDERS.join('|')})/[^\\s'"\`)]+`, 'g');
  const bare = Object.entries(sources).flatMap(([file, text]) =>
    (text.match(address) ?? []).filter((found) => !found.includes('?v=')).map((found) => `${file}: ${found}`),
  );
  expect(bare).toEqual([]);
});
