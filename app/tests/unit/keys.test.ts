import { expect, it } from 'vitest';
import { isBrowserKey } from '../../src/lib/keys.ts';

const press = (keys: string) => { const all = keys.split('+'); return { key: all.at(-1)!, ctrlKey: all.includes('Ctrl'), shiftKey: all.includes('Shift'), altKey: all.includes('Alt') }; };
it.each(['F5', 'Ctrl+F5', 'F12', 'F7', 'Ctrl+r', 'Ctrl+Shift+R', 'Ctrl+p', 'Ctrl+s', 'Ctrl+u', 'Ctrl+Shift+I', 'Ctrl+Shift+J', 'Ctrl+Shift+C'])('%s belongs to a browser', (keys) => { expect(isBrowserKey(press(keys))).toBe(true); });
it.each(['r', 'P', 'Enter', 'F2', 'Escape', 'Ctrl+c', 'Ctrl+v', 'Ctrl+x', 'Ctrl+a', 'Ctrl+z', 'Ctrl+y', 'Ctrl+f', 'Ctrl+n', 'Ctrl+b', 'Ctrl+1', 'Ctrl+Enter', 'Ctrl+Alt+r', 'Shift+I'])('%s stays', (keys) => { expect(isBrowserKey(press(keys))).toBe(false); });
