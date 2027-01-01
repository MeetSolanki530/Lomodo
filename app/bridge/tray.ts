import type { Model, Settings, Status } from '../src/lib/backend/types.ts';
import { strings } from '../src/lib/strings.ts';

/** One line of the menu at the icon next to the clock. Null is a line between them. */
export type Item = { id?: string; text: string; /** With a tick, or room for one. */ on?: boolean; /** Can only be read. */ off?: boolean; items?: (Item | null)[] } | null;
export interface Menu { tip: string; items: Item[] }

/** What the menu shows now. The window program (core/src/tray.rs) draws it, and sends back the id of what was clicked. */
export function trayMenu({ status, models, settings, image = '' }: { /** The model for images, while it is loaded. */ image?: string; status: Status; models: Pick<Model, 'id' | 'name'>[]; settings: Pick<Settings, 'network'> }): Menu {
  const text = strings.tray;
  const model = models.find((m) => m.id === status.modelId);
  const state = status.state === 'loading' && model ? text.loading(model.name) : model ? text.loaded(model.name) : status.state === 'failed' ? text.failed : text.none;
  return {
    tip: model ? `Lomodo\n${state}` : 'Lomodo',
    items: [
      { id: 'open', text: text.open },
      null,
      { text: text.models, items: [
        { text: state, off: true },
        ...(model ? [{ id: 'unload', text: text.unload }] : []),
        ...(image ? [{ text: text.loaded(image), off: true }, { id: 'unload-image', text: text.unload }] : []),
        null,
        ...(models.length ? [...models].sort((a, b) => a.name.localeCompare(b.name)).map((m) => ({ id: `load ${m.id}`, text: m.name, on: m.id === status.modelId, off: status.state === 'loading' })) : [{ text: text.noModels, off: true }]),
        null,
        { id: 'show downloads', text: text.myModels },
        { id: 'show models', text: text.findModels },
      ] },
      { text: text.server, items: [
        { text: status.paused ? text.paused : text.runs(`${status.address}/v1`), off: true },
        { id: status.paused ? 'resume' : 'pause', text: status.paused ? text.resume : text.pause },
        null,
        { id: 'copy address', text: text.copyAddress },
        { id: 'copy key', text: text.copyKey },
        { id: 'network', text: text.network, on: settings.network },
        null,
        { id: 'show api', text: text.api },
      ] },
      { id: 'show settings/logs', text: text.logs },
      { id: 'show settings', text: text.settings },
      null,
      { id: 'quit', text: text.quit },
    ],
  };
}
