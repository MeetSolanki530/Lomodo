<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Settings } from '../lib/backend/types.ts';
  import { thousands } from '../lib/format.ts';
  import { releases, version } from '../lib/releases.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.settings;
  const s = $derived(app.settings);
  const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' });
  const themes: Settings['theme'][] = ['system', 'light', 'dark'];
</script>

{#if s}
  <div class="scroll"><div class="page">
    <label for="context">{text.context}</label>
    <div>
      <select id="context" aria-describedby="context-help" value={s.context} onchange={(e) => app.change({ context: Number(e.currentTarget.value) })}>
        {#each [4096, 8192, 16384, 32768, 65536] as n}<option value={n}>{text.tokens(thousands(n))}</option>{/each}
      </select>
      <p id="context-help" class="muted">{text.contextHelp}</p>
    </div>

    <label for="think">{text.think}</label>
    <div>
      <select id="think" aria-describedby="think-help" value={s.thinkTokens} onchange={(e) => app.change({ thinkTokens: Number(e.currentTarget.value) })}>
        {#each [256, 1024, 4096] as n}<option value={n}>{text.tokens(n.toLocaleString('en'))}</option>{/each}
        <option value={0}>{text.noLimit}</option>
      </select>
      <p id="think-help" class="muted">{text.thinkHelp}</p>
    </div>

    {#if app.status?.voices.length}
      <label for="voice">{text.voice}</label>
      <div class="line">
        <select id="voice" value={s.voice || app.status.voices[0]} onchange={(e) => app.change({ voice: e.currentTarget.value })}>
          {#each app.status.voices as voice}<option value={voice}>{voice}</option>{/each}
        </select>
        <label><input type="checkbox" checked={s.readAloud} onchange={(e) => app.change({ readAloud: e.currentTarget.checked })} />{text.readAloud}</label>
      </div>
    {/if}

    <label for="idle">{text.idle}</label>
    <select id="idle" value={s.idleMinutes} onchange={(e) => app.change({ idleMinutes: Number(e.currentTarget.value) })}>
      {#each [5, 10, 30] as n}<option value={n}>{text.minutes(n)}</option>{/each}
      <option value={0}>{text.never}</option>
    </select>

    <label for="auto">{text.auto}</label>
    <div>
      <select id="auto" aria-describedby="auto-help" value={s.autoLoad ? 'load' : 'refuse'} onchange={(e) => app.change({ autoLoad: e.currentTarget.value === 'load' })}>
        <option value="load">{text.autoLoad}</option>
        <option value="refuse">{text.autoRefuse}</option>
      </select>
      <p id="auto-help" class="muted">{s.autoLoad ? text.autoLoadHelp : text.autoRefuseHelp}</p>
    </div>

    <label for="closing">{text.closing}</label>
    <div>
      <select id="closing" aria-describedby="closing-help" value={s.tray ? 'tray' : 'stop'} onchange={(e) => app.change({ tray: e.currentTarget.value === 'tray' })}>
        <option value="stop">{text.stopAll}</option>
        <option value="tray">{text.stay}</option>
      </select>
      <p id="closing-help" class="muted">{s.tray ? text.stayHelp : text.stopHelp}</p>
    </div>

    <label for="folder">{text.folder}</label>
    <div class="line">
      <input id="folder" spellcheck="false" value={s.folder} onchange={(e) => app.change({ folder: e.currentTarget.value.trim() })} />
      <button onclick={() => app.attempt(() => app.backend.openFolder())}>{text.open}</button>
    </div>

    <span id="theme">{text.theme}</span>
    <div class="line" role="radiogroup" aria-labelledby="theme">
      {#each themes as theme}<label><input type="radio" name="theme" checked={s.theme === theme} onchange={() => app.change({ theme })} />{text[theme]}</label>{/each}
    </div>

    <span>{text.version}</span>
    <span class="value" data-content>{version}</span>

    <span>{text.changes}</span>
    <div class="releases" data-content>
      {#each releases as release, i (release.version)}
        <details open={i === 0}>
          <summary>{release.version}, {day.format(new Date(release.date))}</summary>
          <ul>{#each release.changes as change}<li>{change}</li>{/each}</ul>
        </details>
      {/each}
    </div>

    <span>{text.engine}</span>
    <span class="muted" data-content>{app.status?.engine || text.missing}</span>
  </div></div>
{/if}

<style>
  .scroll { flex: 1; }
  .page { max-width: 780px; margin: 0 auto; display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 26px 32px; align-content: start; padding: 40px 32px; }
  .page > :nth-child(odd) { font-weight: 650; padding-top: 6px; }
  .page > :last-child, .value, .releases { padding-top: 6px; }
  details + details { margin-top: 10px; }
  summary { cursor: pointer; width: fit-content; }
  ul { margin: 8px 0 14px; padding-left: 20px; }
  li { margin-bottom: 5px; }
  select { min-width: 200px; justify-self: start; }
  p { margin-top: 6px; }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; min-height: 34px; }
  .line input:not([type='radio']) { flex: 1; min-width: 200px; }
  .line:has(button) { gap: 8px; }
  @media (max-width: 760px) { .page { grid-template-columns: 140px minmax(0, 1fr); gap: 22px 20px; padding: 24px 20px; } }
</style>
