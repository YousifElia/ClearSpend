/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    restoreMocks: true,
  },
});
