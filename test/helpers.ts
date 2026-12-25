import { createExecutionContext, waitOnExecutionContext, type D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import type { Ctx } from '../server/modules.js';
import type { Env } from '../worker/env.js';
import worker from '../worker/index.js';

export interface TestEnv extends Env {
  TEST_CONTENT_MIGRATIONS: D1Migration[];
  TEST_GAME_MIGRATIONS: D1Migration[];
}

export const testEnv = env as unknown as TestEnv;
export const ORIGIN = 'https://idig.test';

/** A context for calling a module directly, with the clock set where the test wants it. */
export const testCtx = (now: Date | string = new Date()): Ctx => ({
  env: testEnv,
  params: {},
  waitUntil: () => {},
  now: () => new Date(now),
});

/** A browser that remembers its cookie, for testing whole conversations with the API. */
export class Visitor {
  cookie: string | null = null;

  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const request = new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(method === 'GET' ? {} : { Origin: ORIGIN }),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        'CF-Connecting-IP': '203.0.113.7',
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const exec = createExecutionContext();
    const response = await worker.fetch(request as never, testEnv, exec);
    await waitOnExecutionContext(exec);
    const set = response.headers.get('Set-Cookie');
    if (set) this.cookie = set.split(';')[0];
    return response;
  }

  get = (path: string) => this.send('GET', path);
  post = (path: string, body: unknown = {}) => this.send('POST', path, body);
}
