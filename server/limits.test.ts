import { describe, expect, it } from 'vitest';
import { testCtx } from '../test/helpers.js';
import { limits, networkOf, overLimit } from './limits.js';

describe('take', () => {
  it('counts exactly, even when everyone asks at once', async () => {
    const ctx = testCtx('2026-12-24T10:00:00Z');
    const answers = await Promise.all(Array.from({ length: 25 }, () => limits.take('rush', 'one', 10, 60, ctx)));
    expect(answers.filter(Boolean)).toHaveLength(10);
  });

  it('stops writing once the limit is reached', async () => {
    const ctx = testCtx('2026-12-24T10:00:00Z');
    for (let i = 0; i < 8; i++) await limits.take('hammer', 'one', 3, 60, ctx);
    const row = await ctx.env.GAME.prepare("SELECT count, expires_at FROM counters WHERE key LIKE 'hammer:%'").first();
    expect(row).toEqual({ count: 3, expires_at: Date.parse('2026-12-24T10:01:00Z') });
  });

  it('keeps names, people and windows apart, and allows nothing at zero', async () => {
    const ctx = testCtx('2026-12-24T10:00:00Z');
    expect(await limits.take('a', 'one', 1, 60, ctx)).toBe(true);
    expect(await limits.take('a', 'one', 1, 60, ctx)).toBe(false);
    expect(await limits.take('b', 'one', 1, 60, ctx)).toBe(true);
    expect(await limits.take('a', 'two', 1, 60, ctx)).toBe(true);
    expect(await limits.take('c', 'one', 0, 60, ctx)).toBe(false);
  });
});

it('overLimit looks without counting', async () => {
  const ctx = testCtx('2026-12-24T11:00:00Z');
  for (let i = 0; i < 5; i++) expect(await overLimit('peek', 'one', 1, 60, ctx)).toBe(false);
  await limits.take('peek', 'one', 1, 60, ctx);
  expect(await overLimit('peek', 'one', 1, 60, ctx)).toBe(true);
});

it('networkOf treats a household as one, however its address is written', () => {
  expect(networkOf('203.0.113.7')).toBe('203.0.113.7');
  expect(networkOf('::ffff:203.0.113.7')).toBe('203.0.113.7');
  const home = '2001:db8:0:1';
  for (const address of ['2001:db8:0:1::1', '2001:0DB8:0000:0001:aaaa:bbbb:cccc:dddd', '2001:db8:0:1:2:3:4:5']) {
    expect(networkOf(address), address).toBe(home);
  }
  expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0');
  expect(networkOf('::1')).toBe('0:0:0:0');
  expect(networkOf('2001:db8:0:2::1')).not.toBe(home);
});
