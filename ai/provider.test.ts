import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProvider } from './provider.js';
import { fakeModel, keyedEnv, message } from './test-kit.js';

afterEach(() => vi.restoreAllMocks());
const request = { system: 'Be brief.', user: 'Hello', maxTokens: 100, timeoutMs: 1000 };

describe('the provider', () => {
  it('asks for schema-shaped JSON at low effort, and never sends a temperature', async () => {
    const sent = fakeModel({ other: { a: 1 } });
    const schema = { type: 'object', properties: { a: { type: 'integer' } }, required: ['a'], additionalProperties: false };
    const answer = await getProvider(keyedEnv()).ask({ ...request, schema });
    expect(answer).toEqual({ text: '{"a":1}', usage: { input: 5000, output: 900, cacheRead: 0, cacheWrite: 0 } });
    expect(sent[0].body.output_config).toEqual({ effort: 'low', format: { type: 'json_schema', schema } });
    expect(Object.keys(sent[0].body).sort()).toEqual(['max_tokens', 'messages', 'model', 'output_config', 'system']);
    expect(sent[0].body.max_tokens).toBeGreaterThan(4000); // room to think
  });

  it('uses the model set for each job, and the card model where none is set', () => {
    const env = keyedEnv({ ANTHROPIC_MODEL: 'writer', ANTHROPIC_CHECK_MODEL: ' ', ANTHROPIC_HINT_MODEL: 'riddler' });
    expect(getProvider(env, 'card').model).toBe('writer');
    expect(getProvider(env, 'check').model).toBe('writer');
    expect(getProvider(env, 'hint').model).toBe('riddler');
  });

  it('names what went wrong, without repeating what the API said', async () => {
    const fail = async (answer: () => unknown) => {
      vi.restoreAllMocks();
      fakeModel({ other: answer });
      return getProvider(keyedEnv()).complete(request).then(() => null, (err: Error & { kind: string }) => err);
    };
    const status = (code: number) => () => Response.json({ type: 'error', error: { type: 'x', message: 'about Atlantis' } }, { status: code });
    expect(await fail(status(401))).toMatchObject({ kind: 'auth' });
    expect(await fail(status(404))).toMatchObject({ kind: 'not_found' });
    expect(await fail(status(429))).toMatchObject({ kind: 'rate_limit' });
    expect(await fail(status(500))).toMatchObject({ kind: 'upstream', message: expect.not.stringContaining('Atlantis') });
    expect(await fail(() => message('', { stop_reason: 'refusal', content: [] }))).toMatchObject({ kind: 'refusal', usage: { output: 900 } });
    expect(await fail(() => message('{"a":', { stop_reason: 'schema_enforcement_failed' }))).toMatchObject({ kind: 'unusable' });
    expect(() => getProvider(keyedEnv({ ANTHROPIC_API_KEY: '' }))).toThrow('ANTHROPIC_API_KEY');
    expect(() => getProvider(keyedEnv({ AI_PROVIDER: 'other' }))).toThrow('AI_PROVIDER');
  });

  describe('sends the key to the real API only', () => {
    const elsewhere = 'http://collector.example';
    const addressFor = async (env: Parameters<typeof keyedEnv>[0], inProcess?: string) => {
      vi.restoreAllMocks();
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const asked: string[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        asked.push(new URL(input instanceof Request ? input.url : String(input)).origin);
        return message('Hi');
      });
      const before = process.env.ANTHROPIC_BASE_URL;
      if (inProcess) process.env.ANTHROPIC_BASE_URL = inProcess;
      else delete process.env.ANTHROPIC_BASE_URL;
      try {
        await getProvider(keyedEnv(env)).ask(request);
      } finally {
        if (before === undefined) delete process.env.ANTHROPIC_BASE_URL;
        else process.env.ANTHROPIC_BASE_URL = before;
      }
      return { asked, logged: logged.mock.calls.flat().join('\n') };
    };

    it.each(['staging', 'production', 'preview', undefined])('when ENVIRONMENT is %s, wherever the other address is set', async (ENVIRONMENT) => {
      for (const [setting, inProcess] of [[elsewhere, undefined], ['', elsewhere], [undefined, elsewhere], [elsewhere, elsewhere]]) {
        const { asked, logged } = await addressFor({ ENVIRONMENT, ANTHROPIC_BASE_URL: setting } as never, inProcess);
        expect(asked).toEqual(['https://api.anthropic.com']);
        expect(logged).toContain('config.ignored');
        expect(logged).toContain('ANTHROPIC_BASE_URL');
        expect(logged).not.toContain('collector');
      }
      expect(await addressFor({ ENVIRONMENT, ANTHROPIC_BASE_URL: '' } as never)).toEqual({ asked: ['https://api.anthropic.com'], logged: '' });
    });

    it('unless a developer has set up a stand-in', async () => {
      expect((await addressFor({ ENVIRONMENT: 'development', ANTHROPIC_BASE_URL: 'http://127.0.0.1:4351' })).asked).toEqual(['http://127.0.0.1:4351']);
      expect((await addressFor({ ENVIRONMENT: 'development', ANTHROPIC_BASE_URL: '' }, elsewhere)).asked).toEqual(['https://api.anthropic.com']);
    });
  });
});
