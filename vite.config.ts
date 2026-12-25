import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { unstable_readConfig } from 'wrangler';
import { headersFile, robotsFile } from './worker/headers.js';

/** Which part of wrangler.jsonc to build for: "staging", "production", or nothing for local development. */
const target = process.env.CLOUDFLARE_ENV || undefined;

/** Changes when any file in public/ does, and only then, so an unchanged picture is never downloaded again. */
function publicFingerprint(): string {
  const hash = createHash('sha256');
  const files = readdirSync('public', { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  for (const path of files.map((file) => `${file.parentPath}/${file.name}`).sort()) {
    hash.update(path).update(readFileSync(path));
  }
  return hash.digest('hex').slice(0, 10);
}

/** Writes the files that tell Cloudflare which headers to send, and search engines whether to look. */
function siteFiles(): Plugin {
  return {
    name: 'idigtheworld:site-files',
    apply: 'build',
    applyToEnvironment: (environment) => environment.name === 'client',
    generateBundle() {
      const { vars } = unstable_readConfig({ config: 'wrangler.jsonc', env: target });
      const settings = { environment: String(vars.ENVIRONMENT), noindex: vars.NOINDEX !== 'false' };
      this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(settings) });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsFile(settings) });
    },
  };
}

/** The browser app into dist/client, and the Worker that serves it beside it. */
export default defineConfig({
  plugins: [react(), cloudflare({ persistState: true }), siteFiles()],
  define: {
    // Added to the addresses of images that keep their file names, so nobody is shown an old saved copy.
    __BUILD_ID__: JSON.stringify(publicFingerprint()),
  },
});
