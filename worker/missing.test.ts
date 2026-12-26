import { describe, expect, it } from 'vitest';
import type { Env } from './env.js';
import { missingFile } from './missing.js';

const page = { fetch: async (request: Request) => new Response(`page at ${new URL(request.url).pathname}`) };
const env = { ENVIRONMENT: 'production', ASSETS: page } as unknown as Env;
const ask = (path: string, method = 'GET') => {
  const request = new Request(`https://idig.test${path}`, { method });
  return missingFile(request, new URL(request.url), env);
};

describe('an address with no file behind it', () => {
  it('gets the app when it could be a page', async () => {
    for (const path of ['/privacy', '/some/deep/page', '/v1.2/page']) {
      expect(await (await ask(path)).text()).toBe('page at /');
    }
  });

  it('gets a 404 nobody keeps when it is a file from an older release', async () => {
    for (const path of ['/assets/index-old123.js', '/textures/gone.png', '/favicon.ico']) {
      const answer = await ask(path);
      expect(answer.status, path).toBe(404);
      expect(answer.headers.get('Cache-Control')).toBe('private, no-store');
      expect(answer.headers.get('X-Content-Type-Options')).toBe('nosniff');
    }
  });

  it('refuses anything that is not a read', async () => {
    expect((await ask('/privacy', 'POST')).status).toBe(404);
  });
});
