import { defineConfig } from 'vite';

/** Bundles the service into one file for the installer. */
export default defineConfig({
  publicDir: false,
  build: { ssr: 'bridge/main.ts', outDir: 'build/service', target: 'node26', rolldownOptions: { output: { entryFileNames: 'service.mjs' } } },
  ssr: { noExternal: true },
});
