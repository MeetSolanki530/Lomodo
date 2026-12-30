import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';
import { bridge } from './bridge/plugin.ts';

export default defineConfig(({ mode }) => ({
  plugins: [svelte({ configFile: false }), ...(mode === 'test' ? [] : [bridge()])],
  cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite',
  server: { host: '127.0.0.1' },
  // Libraries in files of their own, so that the page itself stays small.
  build: { target: 'es2022', rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'code', test: /node_modules[\\/]highlight\.js/ }, { name: 'text', test: /node_modules[\\/](temml|marked|dompurify)/ }] } } } },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'jsdom', testTimeout: 15000 },
}));
