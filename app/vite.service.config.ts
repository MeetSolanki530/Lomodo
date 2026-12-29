import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

/** Bundles the service into one file for the installer. */
export default defineConfig({
  // The call of the app also runs in a terminal, and its code uses the runes of Svelte.
  plugins: [svelte({ configFile: false })],
  publicDir: false,
  build: { ssr: 'bridge/main.ts', outDir: 'build/service', target: 'node26', rolldownOptions: { output: { entryFileNames: 'service.mjs', codeSplitting: false } } },
  ssr: { noExternal: true },
});
