import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** The browser app into dist/client, and the Worker that serves it beside it. */
export default defineConfig({
  plugins: [react(), cloudflare({ persistState: true })],
  define: {
    // Changes with every build. Added to the addresses of images that keep their
    // file names, so a new deploy can never be shown an old saved copy.
    __BUILD_ID__: JSON.stringify(Date.now().toString(36)),
  },
});
