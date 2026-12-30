import { expect, it } from 'vitest';
import window from '../../../core/tauri.conf.json' with { type: 'json' };
import app from '../../package.json' with { type: 'json' };
import { release, version } from '../../src/lib/releases.ts';

it('shows the real version, its day and what is new in it', () => {
  expect(version).toBe(app.version);
  expect(window.version).toBe(app.version);
  expect(release.changes.length).toBeGreaterThan(0);
  expect(Number.isNaN(Date.parse(release.date))).toBe(false);
});
