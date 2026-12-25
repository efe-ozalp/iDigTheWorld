import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../server/modules.js';
import { testCtx } from '../test/helpers.js';
import { costMicrousd, worstCaseMicrousd } from './prices.js';
import { BudgetError, committedMicrousd, paidModels, reserve, settle, SHARES } from './spend.js';
import { fakeModel, keyedEnv, message } from './test-kit.js';

const ctxAt = (now: string, cap = '0.01'): Ctx => ({ ...testCtx(now), env: keyedEnv({ AI_DAILY_CAP_USD: cap }) });
const row = (ctx: Ctx, day: string) =>
  ctx.env.CONTENT.prepare('SELECT reserved_microusd AS reserved, spent_microusd AS spent FROM ai_spend WHERE day = ?1').bind(day).first();
const request = { user: 'Hello', maxTokens: 100, timeoutMs: 1000 };

afterEach(() => vi.restoreAllMocks());

describe('the spending cap', () => {
  it('holds when many calls ask at the same moment', async () => {
    const ctx = ctxAt('2027-01-01T10:00:00Z'); // 10,000 millionths
    const ids = await Promise.all(Array.from({ length: 50 }, () => reserve(ctx, 900, 1, 60_000)));
    expect(ids.filter(Boolean)).toHaveLength(11);
    expect(await row(ctx, '2027-01-01')).toEqual({ reserved: 9900, spent: 0 });

    // What is settled for less makes room again, but never for more than the cap.
    await Promise.all(ids.filter(Boolean).map((id) => settle(ctx, id!, 100)));
    expect(await row(ctx, '2027-01-01')).toEqual({ reserved: 0, spent: 1100 });
    const more = await Promise.all(Array.from({ length: 50 }, () => reserve(ctx, 900, 1, 60_000)));
    expect(more.filter(Boolean)).toHaveLength(9);
    expect(await committedMicrousd(ctx)).toBe(1100 + 9 * 900);
  });

  it('starts again at midnight UTC, and settles a call on the day it was reserved', async () => {
    const late = ctxAt('2027-01-02T23:59:59Z');
    const id = await reserve(late, 10_000, 1, 60_000);
    expect(await reserve(late, 1, 1, 60_000)).toBeNull();
    const next = ctxAt('2027-01-03T00:00:01Z');
    expect(await reserve(next, 10_000, 1, 60_000)).not.toBeNull();
    await settle(next, id!, 50);
    expect(await row(next, '2027-01-02')).toEqual({ reserved: 0, spent: 50 });
  });

  it('finds money reserved by a request that died, and counts it as spent once', async () => {
    const id = await reserve(ctxAt('2027-01-04T10:00:00Z'), 4000, 1, 60_000);
    await reserve(ctxAt('2027-01-04T10:00:59Z'), 100, 1, 60_000);
    expect(await row(ctxAt('2027-01-04'), '2027-01-04')).toEqual({ reserved: 4100, spent: 0 });
    const later = ctxAt('2027-01-04T10:01:00Z');
    await reserve(later, 100, 1, 60_000);
    expect(await row(later, '2027-01-04')).toEqual({ reserved: 200, spent: 4000 });
    // The request turns out to be alive after all: its cost is already in.
    await settle(later, id!, 700);
    expect(await row(later, '2027-01-04')).toEqual({ reserved: 200, spent: 4000 });
  });

  it('keeps the last part for the hints', async () => {
    const ctx = ctxAt('2027-01-05T10:00:00Z');
    expect(await reserve(ctx, 8000, SHARES.cards, 60_000)).not.toBeNull();
    expect(await reserve(ctx, 1, SHARES.cards, 60_000)).toBeNull();
    expect(await reserve(ctx, 2000, SHARES.hints, 60_000)).not.toBeNull();
    expect(await reserve(ctx, 1, SHARES.hints, 60_000)).toBeNull();
  });

  it('stops everything at 0, and at a setting it cannot read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const cap of ['0', 'one dollar', '-3']) expect(await reserve(ctxAt('2027-01-06T10:00:00Z', cap), 1, 1, 60_000)).toBeNull();
    // Empty means the dollar in config/ai.ts.
    expect(await reserve(ctxAt('2027-01-06T10:00:00Z', ''), 1_000_000, 1, 60_000)).not.toBeNull();
  });
});

describe('a paid call', () => {
  const day = '2027-01-07';
  const spentBy = async (answer: () => unknown, ctx = ctxAt(`${day}T10:00:00Z`, '1')) => {
    const before = await committedMicrousd(ctx);
    vi.restoreAllMocks();
    const sent = fakeModel({ other: answer });
    const error = await paidModels(ctx, 1)('card', request).then(() => null, (err: unknown) => err as Error);
    expect(await row(ctx, day)).toMatchObject({ reserved: 0 });
    return { cost: (await committedMicrousd(ctx)) - before, error, sent };
  };

  it('costs what the model says it used', async () => {
    const { cost, error } = await spentBy(() => 'Hi');
    expect(error).toBeNull();
    expect(cost).toBe(5000 * 0.1 + 900 * 0.5);
  });

  it('costs nothing when the API refused the request, but counts an answer that was no use', async () => {
    const overloaded = await spentBy(() => Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'busy' } }, { status: 529 }));
    expect(overloaded.cost).toBe(0);
    expect(overloaded.sent).toHaveLength(1); // no silent retries: each call is paid for once
    expect((await spentBy(() => message('No', { stop_reason: 'refusal' }))).cost).toBe(950);
    expect((await spentBy(() => message('Half a', { stop_reason: 'max_tokens' }))).cost).toBe(950);
  });

  it('counts at its worst case when it timed out, because the model may have finished', async () => {
    const { cost, error } = await spentBy(() => new Promise((_, reject) => setTimeout(() => reject(new DOMException('late', 'AbortError')), 1100)));
    expect(error).toMatchObject({ kind: 'timeout' });
    expect(cost).toBe(worstCaseMicrousd('claude-haiku-5-5', request));
  });

  it('counts at its worst case when the connection is lost or the answer is cut off', async () => {
    const worst = worstCaseMicrousd('claude-haiku-5-5', request);
    const lost = await spentBy(() => Promise.reject(new TypeError('Network connection lost.')));
    expect(lost).toMatchObject({ cost: worst, error: { kind: 'network' } });
    const half = await spentBy(() => new Response('{"id":"msg_1","type":"mess', { headers: { 'Content-Type': 'application/json' } }));
    expect(half.cost).toBe(worst);
    const page = await spentBy(() => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }));
    expect(page.cost).toBe(worst);
    // The API gave up on work it had begun.
    expect((await spentBy(() => new Response('{}', { status: 504 }))).cost).toBe(worst);
    for (const status of [400, 401, 404, 413, 429, 500, 529]) expect((await spentBy(() => new Response('{}', { status }))).cost).toBe(0);
  });

  it('cannot pass the cap when every connection is lost', async () => {
    const ctx = ctxAt('2027-01-08T10:00:00Z', '0.01');
    vi.restoreAllMocks();
    const sent = fakeModel({ other: () => Promise.reject(new TypeError('Network connection lost.')) });
    for (let i = 0; i < 40; i++) await paidModels(ctx, 1)('card', request).catch(() => {});
    expect(sent).toHaveLength(Math.floor(10_000 / worstCaseMicrousd('claude-haiku-5-5', request)));
    expect(await committedMicrousd(ctx)).toBeLessThanOrEqual(10_000);
  });

  it('gives up on an answer that stalls after its headers', async () => {
    const stalled = () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"id":')) }), { headers: { 'Content-Type': 'application/json' } });
    const started = Date.now();
    const { cost, error } = await spentBy(stalled);
    expect(Date.now() - started).toBeLessThan(1500);
    expect(error).toMatchObject({ kind: 'timeout' });
    expect(cost).toBe(worstCaseMicrousd('claude-haiku-5-5', request));
  });

  it('is not made when there is no money for its worst case', async () => {
    const { error, sent } = await spentBy(() => 'Hi', ctxAt(`${day}T10:00:00Z`, '0.0001'));
    expect(error).toBeInstanceOf(BudgetError);
    expect(sent).toEqual([]);
  });
});

describe('prices', () => {
  it('follow the length of the prompt, and are never too low for an unknown model', () => {
    const usage = { input: 100_000, output: 1000, cacheRead: 0, cacheWrite: 0 };
    expect(costMicrousd('claude-haiku-5-5', usage)).toBe(10_500);
    expect(costMicrousd('claude-haiku-5-5', { ...usage, cacheRead: 1 })).toBe(52_501);
    expect(costMicrousd('claude-sonnet-5-6', usage)).toBe(210_000);
    expect(costMicrousd('claude-something-new', usage)).toBeGreaterThan(costMicrousd('claude-sonnet-5-6', usage));
  });
});
