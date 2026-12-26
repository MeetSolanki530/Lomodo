import { expect, it } from 'vitest';
import window from '../../../core/tauri.conf.json' with { type: 'json' };
import app from '../../package.json' with { type: 'json' };
import { releases, version } from '../../src/lib/releases.ts';

it('shows the real version, newest first, with changes for each release', () => {
  expect(version).toBe(app.version);
  expect(window.version).toBe(app.version);
  const order = releases.map((r) => r.version);
  expect(order).toEqual([...order].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })));
  for (const release of releases) {
    expect(release.changes.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(release.date))).toBe(false);
  }
});
