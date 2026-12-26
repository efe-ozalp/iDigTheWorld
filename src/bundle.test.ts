import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, type Rollup } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { MOCK_DIGS } from './data/mock';

/**
 * Builds the browser app and searches what players would download. The day's
 * sticker is chosen, kept and drawn on the server only, so nothing from there
 * may be in it, not even the rules for choosing.
 */
const root = fileURLToPath(new URL('..', import.meta.url));
let files: (Rollup.OutputChunk | Rollup.OutputAsset)[];

beforeAll(async () => {
  const built = (await build({
    root,
    configFile: false,
    envFile: false,
    logLevel: 'error',
    // The pictures in public/ are the team's own and are not generated.
    publicDir: false,
    plugins: [react()],
    define: { __BUILD_ID__: '"test"' },
    build: { write: false, minify: false, reportCompressedSize: false },
  })) as Rollup.RollupOutput;
  files = built.output;
}, 60_000);

const text = (file: Rollup.OutputChunk | Rollup.OutputAsset): string =>
  file.type === 'chunk' ? file.code : typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source);

describe('the built browser app', () => {
  it('is made of nothing but src/, shared/ and packages', () => {
    const own = files
      .flatMap((file) => (file.type === 'chunk' ? Object.keys(file.modules) : []))
      .map((id) => id.replace(/^\0/, ''))
      .filter((id) => id.startsWith(root) && !id.includes('/node_modules/'))
      .map((id) => id.slice(root.length).replace(/^\//, ''));
    expect(own).toContain('src/lib/daily.ts');
    expect(own.filter((id) => !/^(src\/|shared\/|index\.html)/.test(id))).toEqual([]);
  });

  it('says nothing about how or where the sticker is hidden', () => {
    const all = files.map((file) => `${file.fileName}\n${text(file)}`).join('\n');
    expect(all.length).toBeGreaterThan(100_000);
    // The app is really in there, so finding nothing below means something.
    expect(all).toContain('/api/daily/claim');
    for (const secret of ['daily_players', 'daily_skips', 'art_id', 'place_id', 'continentWeights', 'reserveDays', 'radiusKm', 'ADMIN_TOKEN', '/api/admin']) {
      expect(all, secret).not.toContain(secret);
    }
    // Place IDs from the lists that stickers are chosen from. The sample digs show theirs on purpose.
    const sampleDigs = MOCK_DIGS.flatMap((dig) => [dig.origin.placeId, dig.destination.placeId]);
    expect((all.match(/\bgn:\d+/g) ?? []).filter((id) => !sampleDigs.includes(id))).toEqual([]);
  });

  it('ships no source maps', () => {
    expect(files.filter((file) => file.fileName.endsWith('.map'))).toEqual([]);
  });
});
