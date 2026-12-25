import { beforeAll, describe, expect, it, vi } from 'vitest';
import { testCtx } from '../test/helpers.js';
import { requireAdmin } from './admin.js';
import type { Ctx } from './modules.js';

const ask = (ctx: Ctx, authorization?: string, ip = '203.0.113.7') =>
  requireAdmin(
    new Request('https://idig.test/api/admin/daily', {
      headers: { 'CF-Connecting-IP': ip, ...(authorization ? { Authorization: authorization } : {}) },
    }),
    ctx,
  );
const withEnv = (ctx: Ctx, env: Partial<Ctx['env']>): Ctx => ({ ...ctx, env: { ...ctx.env, ...env } });

describe('requireAdmin', () => {
  beforeAll(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('lets the right token in, however often', async () => {
    const ctx = testCtx('2026-12-24T10:00:00Z');
    for (let i = 0; i < 12; i++) await ask(ctx, 'Bearer test-admin-token');
  });

  it('refuses a wrong, missing or half-right token', async () => {
    const ctx = testCtx('2026-12-24T11:00:00Z');
    for (const header of [undefined, 'Bearer nope', 'test-admin-token', 'Bearer test-admin-toke', 'Basic test-admin-token']) {
      await expect(ask(ctx, header)).rejects.toMatchObject({ status: 401, code: 'not_admin' });
    }
  });

  it('shuts a network out for the hour after ten wrong tries, even with the right token', async () => {
    const ctx = testCtx('2026-12-24T12:00:00Z');
    for (let i = 0; i < 10; i++) await expect(ask(ctx, 'Bearer guess')).rejects.toMatchObject({ status: 401 });
    await expect(ask(ctx, 'Bearer guess')).rejects.toMatchObject({ status: 429, retryAfter: 3600 });
    await expect(ask(ctx, 'Bearer test-admin-token')).rejects.toMatchObject({ status: 429 });
    await ask(ctx, 'Bearer test-admin-token', '198.51.100.4');
    await ask(testCtx('2026-12-24T13:00:00Z'), 'Bearer test-admin-token');
  });

  it('stays shut when no token, or a weak one, has been set up', async () => {
    const ctx = testCtx('2026-12-24T14:00:00Z');
    await expect(ask(withEnv(ctx, { ADMIN_TOKEN: '' }), 'Bearer ')).rejects.toMatchObject({ status: 503 });
    const weak = withEnv(ctx, { ENVIRONMENT: 'production' });
    await expect(ask(weak, 'Bearer test-admin-token')).rejects.toMatchObject({ status: 503 });
  });
});
