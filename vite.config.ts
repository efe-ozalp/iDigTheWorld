import { existsSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import { runApiHandler, sendJson } from './server/adapter.js';

/**
 * The hackathon server: serves /api/<name> from api/<name>.ts during
 * `npm run dev:node`. This is the same mapping server.js uses on Databricks.
 */
function devApi(): Plugin {
  return {
    name: 'idigtheworld:dev-api',
    apply: 'serve',
    configureServer(server) {
      // Handlers read process.env in production, so mirror .env.local into it.
      const fileEnv = loadEnv(server.config.mode, server.config.root, '');
      for (const [key, value] of Object.entries(fileEnv)) process.env[key] ??= value;

      server.middlewares.use(async (req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0];
        if (pathname !== '/api' && !pathname.startsWith('/api/')) return next();

        const name = /^\/api\/([\w-]+)\/?$/.exec(pathname)?.[1];
        const file = name && !name.startsWith('_') ? `/api/${name}.ts` : null;
        if (!file || !existsSync(join(server.config.root, file))) {
          sendJson(res, 404, { error: 'not_found' });
          return;
        }

        try {
          await runApiHandler(await server.ssrLoadModule(file), req, res);
        } catch (err) {
          server.ssrFixStacktrace(err as Error);
          next(err);
        }
      });
    },
  };
}

/**
 * Two builds live side by side until the move to Cloudflare is finished:
 *
 *   npm run dev, npm run build:worker   the public app, on the Workers runtime
 *   --mode node (npm run build, start)  the hackathon version, for Databricks
 */
export default defineConfig(({ mode, isSsrBuild }) => {
  const node = mode === 'node';
  return {
    plugins: [react(), node ? devApi() : cloudflare({ persistState: true })],
    define: {
      // Changes with every build. Added to the addresses of images that keep their
      // file names, so a new deploy can never be shown an old saved copy.
      __BUILD_ID__: JSON.stringify(Date.now().toString(36)),
    },
    build: {
      outDir: node ? 'dist' : 'dist-worker',
      // The second Node build pass (server/routes.ts into dist-server/) has no use for the public folder.
      copyPublicDir: !(node && isSsrBuild),
    },
  };
});
