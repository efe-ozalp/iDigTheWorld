import { describe, expect, it, vi } from 'vitest';
import { testEnv } from '../test/helpers.js';
import wranglerText from '../wrangler.jsonc?raw';
import { JOBS, runScheduled, type Job } from './jobs.js';

const exec = { waitUntil: () => {} };
const at = new Date('2026-12-24T12:00:00Z');

describe('scheduled jobs', () => {
  it('are all planned for a time Cloudflare is told about', () => {
    const planned = /"crons":\s*(\[[^\]]*\])/.exec(wranglerText)![1];
    for (const job of JOBS) expect(JSON.parse(planned), job.name).toContain(job.cron);
  });

  it('run together at the same time, and one failing does not stop the next', async () => {
    const lines: string[] = [];
    for (const level of ['info', 'error'] as const) vi.spyOn(console, level).mockImplementation((line) => lines.push(line));
    const ran: string[] = [];
    const job = (name: string, cron: string, run = async () => {}): Job => ({
      name,
      cron,
      run: async (ctx) => {
        ran.push(`${name} ${ctx.now().toISOString()}`);
        await run();
      },
    });
    const jobs = [
      job('one', '0 12 * * *', async () => {
        throw new Error('The sticker is in Atlantis');
      }),
      job('two', '0 12 * * *'),
      job('three', '0 23 * * *'),
    ];
    await expect(runScheduled('0 12 * * *', at, testEnv, exec, jobs)).rejects.toThrow('one');
    expect(ran).toEqual(['one 2026-12-24T12:00:00.000Z', 'two 2026-12-24T12:00:00.000Z']);
    expect(lines.join()).not.toContain('Atlantis');
    vi.restoreAllMocks();
  });
});
