import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

// Cross-origin isolation lets onnxruntime-web use SharedArrayBuffer for
// multi-threaded WASM. The same headers are shipped for Render in
// public/_headers; dev and preview mirror them so field performance matches.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/**
 * Mirror Render's immutable asset headers in dev/preview. The 16 MB model and
 * 15 MB ORT runtime are fetched from inside the inference worker, so the
 * browser HTTP cache is what makes an offline reload work; `no-cache` would
 * force revalidation and fail with no network.
 */
function immutableAssetHeaders(): Plugin {
  const mark = (req: { url?: string }, res: { setHeader: (name: string, value: string) => void }) => {
    const pathname = (req.url ?? '').split('?')[0];
    if (/^\/(models|ort|assets)\//.test(pathname)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  };
  return {
    name: 'leafopen-immutable-asset-headers',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        mark(req, res);
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        mark(req, res);
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [
    immutableAssetHeaders(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/*.png', 'social-card.png'],
      manifest: {
        name: 'LeafOpen — Field Crop Diagnostics',
        short_name: 'LeafOpen',
        description:
          'On-device rice leaf disease recognition, field counting and journal-ready export. Photos never leave the device.',
        theme_color: '#0e2a1e',
        background_color: '#f4f2e9',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/',
        scope: '/',
        categories: ['productivity', 'utilities', 'medical'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2,json,mjs}'],
        // The 16 MB checkpoint and 14 MB WASM runtime are cached by the app's
        // own first load (runtime caching) instead of blocking SW install and
        // duplicating a large download.
        globIgnores: ['**/models/**', '**/ort/**', '**/assets/ort-wasm-*.wasm', '**/social-card.png'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /\/models\/.*\.(onnx|json)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'leafopen-models-v1',
              expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/ort\/.*\.(wasm|mjs)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'leafopen-ort-v1',
              expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  server: {
    headers: isolationHeaders,
  },
  preview: {
    headers: isolationHeaders,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
  worker: {
    format: 'es',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
});
