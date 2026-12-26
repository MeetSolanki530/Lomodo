import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';
import { bridge } from './bridge/plugin.ts';

export default defineConfig(({ mode }) => ({
  plugins: [svelte(), ...(mode === 'test' ? [] : [bridge()])],
  cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite',
  server: { host: '127.0.0.1' },
  build: { target: 'es2022' },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'jsdom' },
}));
