import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/ui',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: 3,
  timeout: 40_000,
  // Edge ships with Windows and uses the same engine as WebView2.
  use: { channel: 'msedge', viewport: { width: 1180, height: 740 }, permissions: ['clipboard-read', 'clipboard-write', 'microphone'],
    // A test tone instead of the real microphone.
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-audio-output'] },
  },
});
