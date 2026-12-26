/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

// Where the built app is served from. The default relative base ('./') makes one build
// work both at a site root (`npm run app`, `vite preview`) and under a sub-path such as
// GitHub Pages (https://gusthanks.github.io/keroo/). Set KEROO_BASE to an absolute path
// (for example `KEROO_BASE=/keroo/ npm run build`) if your host needs one.
const base = process.env.KEROO_BASE?.trim() || './';

const SW_ASSETS_MARKER = 'const BUILD_ASSETS = [];';

/**
 * Writes the hashed JS and CSS file names of this build into dist/sw.js, so the service
 * worker precaches the whole app when it installs and Keroo opens offline right after the
 * first visit. The cache name gets a suffix derived from those names: a new build means a
 * new cache, and the worker's `activate` step drops the old one.
 */
function kerooServiceWorkerPrecache(): Plugin {
  let outDir = 'dist';
  let assets: string[] = [];
  return {
    name: 'keroo-sw-precache',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    writeBundle(_options, bundle) {
      assets = Object.keys(bundle)
        .filter((fileName) => /\.(?:js|css)$/.test(fileName))
        .sort();
    },
    closeBundle() {
      if (assets.length === 0) return;
      const swPath = path.join(outDir, 'sw.js');
      const source = readFileSync(swPath, 'utf8');
      if (!source.includes(SW_ASSETS_MARKER)) {
        throw new Error(`keroo-sw-precache: "${SW_ASSETS_MARKER}" not found in public/sw.js`);
      }
      const buildId = createHash('sha256').update(assets.join('\n')).digest('hex').slice(0, 8);
      const patched = source
        .replace(SW_ASSETS_MARKER, `const BUILD_ASSETS = ${JSON.stringify(assets)};`)
        .replace(/const CACHE_NAME = '([^']+)';/, `const CACHE_NAME = '$1-${buildId}';`);
      writeFileSync(swPath, patched);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  base,
  plugins: [react(), kerooServiceWorkerPrecache()],
  build: {
    // The documented browser floor (README "Browser support"). oklch() colors and
    // crypto.randomUUID() set it; Vite 8's default target would drop Safari < 16.4.
    target: ['chrome111', 'edge111', 'firefox113', 'safari15.4'],
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    globals: true,
    // Nested agent worktrees contain other checkouts, not this app's test suite.
    include: ['src/**/*.test.{ts,tsx}'],
    pool: 'threads',
    maxWorkers: 2,
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
  },
});
