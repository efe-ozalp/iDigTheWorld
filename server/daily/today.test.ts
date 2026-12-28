import { expect, it, vi } from 'vitest';
import { testCtx, testEnv } from '../../test/helpers.js';

const filling = Promise.resolve();
const fillForDevelopment = vi.fn(() => filling);
vi.doMock(import('./reserve.js'), () => ({ fillForDevelopment }));

it('on a developer’s machine, hands over making the day’s sticker, so it is finished when the page has gone', async () => {
  // The helpers have loaded the whole app already, with the real job in it.
  vi.resetModules();
  const { daily } = await import('./today.js');
  const kept: Promise<unknown>[] = [];
  await daily({
    ...testCtx('2026-12-24T12:00:00Z'),
    env: { ...testEnv, ENVIRONMENT: 'development' },
    waitUntil: (work) => void kept.push(work),
  });
  expect(fillForDevelopment).toHaveBeenCalledOnce();
  expect(kept.includes(filling)).toBe(true);
});
