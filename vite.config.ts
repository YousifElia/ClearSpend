/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { createHash } from 'node:crypto';
import { hostedBuildProblems, hostedHeaders, hostedSupabaseUrl, inlineScripts } from './src/config/hostedBuild';

/** Test files that run the migrations on PGlite (see the `test.projects` note below). */
const PGLITE_SUITES = ['src/sync/database.test.ts', 'src/sync/engine.test.ts', 'src/sync/bankSync.test.ts'];

/**
 * The site friends open (`npm run build:hosted`, or any build that sets VITE_ACCOUNTS_REQUIRED):
 * refuse to build with settings that would run without accounts, point at a local Supabase stack
 * or carry a secret key, and write Cloudflare Pages' response headers (dist/_headers).
 */
function hostedBuild(env: Record<string, string>): Plugin {
  let page: string | null = null;
  return {
    name: 'clearspend-hosted-build',
    apply: 'build',
    buildStart() {
      const problems = hostedBuildProblems(env);
      if (problems.length > 0) {
        const list = problems.map((p) => `\n - ${p}`).join('');
        this.error(`Hosted build refused:${list}\nSet them in .env.hosted.local, or in the host's build settings (README: "Private beta (hosted)").`);
      }
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        page = html;
      },
    },
    generateBundle: {
      // After Vite has finished index.html, whose inline scripts the headers must allow.
      order: 'post',
      handler() {
        if (!page) this.error('The security headers were about to be written before the page they describe.');
        const hashes = inlineScripts(page).map((code) => createHash('sha256').update(code).digest('base64'));
        this.emitFile({ type: 'asset', fileName: '_headers', source: hostedHeaders(hostedSupabaseUrl(env.VITE_SUPABASE_URL)!, hashes) });
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const hosted = mode === 'hosted' || env.VITE_ACCOUNTS_REQUIRED === 'true';
  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(hosted ? [hostedBuild(env)] : []),
      // Installable app: manifest, icons, and a service worker that keeps the app itself (not your
      // data, which lives in IndexedDB) available offline. Production builds only.
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: 'ClearSpend',
          short_name: 'ClearSpend',
          description: 'Track your money, understand your habits, and make better financial decisions.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          background_color: '#f4efe4',
          theme_color: '#f4efe4',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          // Every route is the same single-page app.
          navigateFallback: '/index.html',
          cleanupOutdatedCaches: true,
        },
        devOptions: { enabled: false },
      }),
    ],
    // Your data lives in the browser's storage for this exact address (origin). A strict port means
    // Vite stops with an error if the port is taken, instead of quietly moving to another port where
    // the app would open empty and look like the data was lost.
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
    build: {
      rollupOptions: {
        output: {
          // Long-lived vendor chunks cache well between app updates.
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (/[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
            if (id.includes('react-router')) return 'router';
            if (/[\\/](dexie|dexie-react-hooks)[\\/]/.test(id)) return 'storage';
            if (id.includes('zod')) return 'validation';
            // Loaded only when accounts are configured (see src/sync/supabaseClient.ts).
            if (id.includes('@supabase')) return 'supabase';
            return undefined;
          },
        },
      },
    },
    test: {
      environment: 'node',
      setupFiles: ['src/test/setup.ts'],
      restoreMocks: true,
      // The PGlite suites start real Postgres instances (WebAssembly) and are CPU- and memory-heavy.
      // They run after the app's tests instead of alongside them, so they can't starve the UI tests'
      // timing (a cause of intermittent failures). File lists live only here: `extends` merges arrays.
      projects: [
        { extends: true, test: { name: 'app', include: ['src/**/*.test.{ts,tsx}'], exclude: PGLITE_SUITES } },
        { extends: true, test: { name: 'database', include: PGLITE_SUITES, sequence: { groupOrder: 1 } } },
      ],
    },
  };
});
